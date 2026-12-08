"""Mirror production orders and warehouse handoffs into local ERPNext."""
import json
from datetime import date
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener

COMPANY = "ISPE Demo"
SOURCE = "Warehouse 1000 - ISPE"
DESTINATION = "Line 2 PSA-L2 - ISPE"
FINISHED_GOODS = "Line 2 Finished Goods - ISPE"


class ERPNext:
    def __init__(self, url):
        self.url = url.rstrip("/")
        self.http = build_opener(HTTPCookieProcessor(CookieJar()))
        self.request("/api/method/login", {"usr": "Administrator", "pwd": "admin"})

    def request(self, path, body=None, method=None, timeout=30):
        data = json.dumps(body).encode() if body is not None else None
        req = Request(self.url + path, data=data, method=method, headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
        })
        try:
            with self.http.open(req, timeout=timeout) as response:
                return json.load(response)
        except HTTPError as exc:
            try:
                detail = json.load(exc)
            except ValueError:
                detail = {}
            raise RuntimeError(f"ERPNext {exc.code} {path}: "
                               f"{detail.get('_server_messages') or detail.get('exception') or exc.reason}") from exc

    def resource(self, doctype, name=None):
        path = "/api/resource/" + quote(doctype, safe="")
        return path if name is None else path + "/" + quote(name, safe="")

    def find(self, doctype, **filters):
        query = urlencode({"filters": json.dumps(filters)})
        matches = self.request(self.resource(doctype) + "?" + query)["data"]
        return matches[0]["name"] if matches else None

    def ensure(self, doctype, filters, fields):
        return self.find(doctype, **filters) or self.request(self.resource(doctype), fields)["data"]["name"]

    def submit(self, purpose, remarks, rows):
        name = self.ensure("Stock Entry", {"remarks": remarks}, {
            "company": COMPANY,
            "stock_entry_type": purpose,
            "remarks": remarks,
            "items": rows,
        })
        return self.submit_document("Stock Entry", name)

    def submit_document(self, doctype, name):
        path = self.resource(doctype, name)
        if self.request(path)["data"]["docstatus"] == 0:
            self.request(path, {"docstatus": 1}, method="PUT")
        return name

    def setup(self):
        if not self.find("Company", name=COMPANY):
            year = date.today().year
            response = self.request("/api/method/frappe.desk.page.setup_wizard.setup_wizard.setup_complete", {
                "args": {
                    "language": "en", "country": "Germany", "timezone": "Europe/Berlin",
                    "currency": "EUR", "company_name": COMPANY, "company_abbr": "ISPE",
                    "fy_start_date": f"{year}-01-01", "fy_end_date": f"{year}-12-31",
                    "chart_of_accounts": "Standard",
                },
            }, timeout=120)
            if not self.find("Company", name=COMPANY):
                raise RuntimeError(f"ERPNext setup did not create the demo company: {response}")

        settings = self.resource("Stock Settings", "Stock Settings")
        if not self.request(settings)["data"]["enable_serial_and_batch_no_for_item"]:
            self.request(settings, {"enable_serial_and_batch_no_for_item": 1}, method="PUT")
        self.setup_workspace()

    def setup_workspace(self):
        title = "ISPE Operations"
        quick_lists = [
            ("Work Order", "Production Work Orders", {"company": ["=", COMPANY], "docstatus": ["=", 1]}),
            ("Stock Entry", "Line 2 Stock Transfers", {
                "company": ["=", COMPANY], "stock_entry_type": ["=", "Material Transfer"], "docstatus": ["=", 1],
            }),
        ]
        workspace = self.ensure("Workspace", {"title": title, "for_user": "Administrator"}, {
            "label": title, "title": title, "type": "Workspace", "module": "Manufacturing", "for_user": "Administrator",
            "quick_lists": [
                {"document_type": doctype, "label": label, "quick_list_filter": json.dumps(filters)}
                for doctype, label, filters in quick_lists
            ],
            "content": json.dumps([
                {"id": f"ispe-list-{index}", "type": "quick_list", "data": {"quick_list_name": label, "col": 6}}
                for index, (_, label, _) in enumerate(quick_lists)
            ]),
        })
        user = self.resource("User", "Administrator")
        if self.request(user)["data"].get("default_workspace") != workspace:
            self.request(user, {"default_workspace": workspace}, method="PUT")


    def warehouses(self):
        for warehouse in (SOURCE, DESTINATION, FINISHED_GOODS):
            self.ensure("Warehouse", {"name": warehouse}, {
                "warehouse_name": warehouse.removesuffix(" - ISPE"), "company": COMPANY,
            })

    def raw_material(self, code):
        self.ensure("Item", {"name": code}, {
            "item_code": code, "item_group": "Raw Material", "stock_uom": "Kg", "has_batch_no": 1,
        })

    def release(self, schedule):
        self.warehouses()
        request = schedule["ProductionRequest"]
        order = request["ID"]
        product = f"ISPE-{order}"
        self.ensure("Item", {"name": product}, {
            "item_code": product, "item_name": f"Demo process order {order}",
            "item_group": "Products", "stock_uom": "Nos",
        })
        components = request["SegmentRequirement"][0]["MaterialRequirement"]
        rows = []
        for component in components:
            code = component["MaterialDefinitionID"]
            self.raw_material(code)
            rows.append({"item_code": code, "qty": float(component["Quantity"]["QuantityString"])})
        bom = self.ensure("BOM", {"item": product, "docstatus": ["<", 2]}, {
            "item": product, "quantity": 1, "company": COMPANY, "currency": "EUR",
            "conversion_rate": 1, "items": rows,
        })
        self.submit_document("BOM", bom)
        work_order = self.request(self.resource("Work Order"), {
            "production_item": product, "bom_no": bom, "company": COMPANY, "qty": 1,
            "source_warehouse": SOURCE, "wip_warehouse": DESTINATION, "fg_warehouse": FINISHED_GOODS,
        })["data"]["name"]
        return self.submit_document("Work Order", work_order)

    def transfer(self, run_id, movement):
        self.warehouses()
        rows = []
        for lot in movement["items"]:
            code = lot["material"]
            self.raw_material(code)
            batch = lot["batch"]
            self.ensure("Batch", {"name": batch}, {"batch_id": batch, "item": code})
            rows.append({
                "item_code": code, "qty": lot["qty"], "basic_rate": 1,
                "use_serial_batch_fields": 1, "batch_no": batch,
            })
        # Seed only the demo quantity for this run, then move it to the line.
        reference = f"ISPE run {run_id} / C33 / {movement['materialDoc']}"
        self.submit("Material Receipt", reference + " / opening stock", [
            {**row, "t_warehouse": SOURCE} for row in rows
        ])
        return self.submit("Material Transfer", reference, [
            {**row, "s_warehouse": SOURCE, "t_warehouse": DESTINATION} for row in rows
        ])


def mirror(url, run_id, connection, payload):
    try:
        erp = ERPNext(url)
        if connection == "C01":
            document = "Work Order " + erp.release(payload["ProductionSchedule"])
        else:
            document = "Stock Entry " + erp.transfer(run_id, payload)
        print(f"ERPNext {connection}: submitted {document} (run {run_id})", flush=True)
    except Exception as exc:
        print(f"ERPNext {connection} failed (run {run_id}): {exc}", flush=True)


if __name__ == "__main__":
    import sys

    ERPNext(sys.argv[1]).setup()
