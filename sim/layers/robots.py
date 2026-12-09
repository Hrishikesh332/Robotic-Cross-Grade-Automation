"""Robots and equipment (level 1): replies from the Kardex (OPC UA), the AMRs (VDA 5050 state) and HPLC-1 (AnIML)."""
from __future__ import annotations

from . import Layer, iso

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli", "LD90-1": "Omron"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class Robots(Layer):
    """Replies from the equipment itself: Kardex (OPC UA), AMRs (VDA 5050 state), HPLC-1 (AnIML)."""
    name = "Robots"

    def __init__(self, bus, ctx, fleet):
        super().__init__(bus, ctx)
        self.fleet = fleet

    def c06_presented(self):
        self.send("C06", {"server": "opc.tcp://kardex-1:4840", "nodeId": "ns=2;s=KARDEX-1.State",
                          "value": {"State": "TRAY_PRESENTED", "Tray": 14, "AccessOpening": 1}, "statusCode": "Good",
                          "sourceTimestamp": iso(self.t)}, "opc.tcp://kardex-1:4840/KARDEX-1/State")

    def vda_state(self, rid, order_id, last_node, actions, loads, checks=None):
        W = self.ctx.world
        x, y, yaw = W.pose(rid)
        st = {**self.fleet._hdr(rid), "orderId": order_id, "orderUpdateId": 0, "lastNodeId": last_node,
              "lastNodeSequenceId": 0, "nodeStates": [], "edgeStates": [], "driving": False,
              "agvPosition": {"x": round(x, 3), "y": round(y, 3), "theta": round(yaw, 4), "mapId": "site-L0", "positionInitialized": True},
              "batteryState": {"batteryCharge": round(W.battery[rid], 1), "charging": False},
              "operatingMode": "AUTOMATIC", "actionStates": [{"actionId": a, "actionStatus": "FINISHED"} for a in actions],
              "loads": [{"loadId": l} for l in loads], "errors": [], "safetyState": {"eStop": "NONE", "fieldViolation": False}}
        if checks:
            # VDA 5050 `information`: the grasp and weight check of every handling unit, from the robot's sensors
            st["information"] = [{"infoType": "PAYLOAD_CHECK", "infoLevel": "INFO",
                                  "infoReferences": [{"referenceKey": "loadId", "referenceValue": c["loadId"]},
                                                     {"referenceKey": "lot", "referenceValue": c["lot"]}],
                                  "infoDescription": (f"{c['loadId']} gross {c['measuredKg']:.3f} kg measured on the wrist force sensor, "
                                                      f"{c['expectedKg']:.3f} kg expected; grip {c['gripN']:.1f} N; {c['result']}")}
                                 for c in checks]
        return st

    def c10_picked(self, checks=None):
        self.send("C10", self.vda_state("YUMI-MOMA-1", "WT-7781", "KDX", ["pick-1", "pick-2"], ["CART-W-07"], checks),
                  vda_topic("YUMI-MOMA-1", "state"))

    def c20_unloaded(self, checks=None):
        self.send("C20", self.vda_state("YUMI-MOMA-1", "TO-004181", "AL-OUT", ["drop-1", "drop-2"], ["CART-W-07"], checks),
                  vda_topic("YUMI-MOMA-1", "state"))

    def c27_arrived(self):
        self.send("C27", self.vda_state("STERIMOVE-1", "TO-004182", "L2", ["dock-cart", "set-down"], []),
                  vda_topic("STERIMOVE-1", "state"))

    def s08_arrived(self):
        self.send("S08", self.vda_state("STERIMOVE-1", "TO-004183", "QC-AL", ["load-sample"], ["S-24117-012"]),
                  vda_topic("STERIMOVE-1", "state"))

    def s15_complete(self):
        self.send("S15", {"AnIML": {"SampleSet": [{"sampleID": "S-24117-012"}],
                                    "ExperimentStepSet": [{"name": "ASSAY-12", "Technique": "HPLC-UV 254 nm", "Instrument": "HPLC-1",
                                                           "Series": "chromatogram (raw data stored)", "RunTime": "8.0 min"}]},
                          "status": "COMPLETE"}, "opc.tcp://hplc-1:4840/LADS/HPLC-1/Assay/State")

    # ---------------------------------------------------------------- in the warehouse at the same time: LD-90 restock
    def w3_ld_loaded(self):
        self.send("W3", self.vda_state("LD90-1", "WT-7790", "WH-P1", ["pick-tote"], ["TOTE-0412"]), vda_topic("LD90-1", "state"))

    def w4_ld_delivered(self):
        self.send("W4", self.vda_state("LD90-1", "WT-7790", "WH-SAMP", ["pick-tote", "drop-tote"], []), vda_topic("LD90-1", "state"))

    # ------------------------------------------------------------ Line 2 equipment (OPC UA, ISA-95 job control, PackML)
    def m02_compound_response(self, ebr):
        v = {k: ebr.ph[k].get("v", {}) for k in ("P3.1.1", "P3.2.2", "P3.3.2", "P3.4.2", "P3.5.1", "P3.5.2")}
        self.send("M02", {"server": "opc.tcp://vsl-l2:4840", "event": "JobResponse",
                          "JobResponse": {"JobResponseID": "24-117-UP3-R1", "JobOrderID": "24-117-UP3", "EndTime": iso(self.t),
                                          "JobState": {"StateText": "Ended.Completed"},
                                          "JobResponseData": [
                                              {"ID": "WFI_Temp_C", "Value": v["P3.1.1"].get("WFI temperature at addition")},
                                              {"ID": "Mix_Mannitol_min", "Value": v["P3.2.2"].get("Mixing")},
                                              {"ID": "Mix_API1_min", "Value": v["P3.3.2"].get("Mixing after container 1")},
                                              {"ID": "Mix_API2_min", "Value": v["P3.4.2"].get("Mixing after octreotide")},
                                              {"ID": "pH", "Value": v["P3.5.1"].get("pH")},
                                              {"ID": "FinalVolume_L", "Value": v["P3.5.2"].get("Final volume")}],
                                          "EquipmentActuals": [{"ID": "VSL-L2", "EquipmentUse": "Compounding"}]}},
                  "opc.tcp://vsl-l2:4840/VSL-L2/JobResponse")

    def m04_integrity(self, ebr):
        bp = ebr.ph["P4.1.1"].get("v", {}).get("Bubble point")
        self.send("M04", {"server": "opc.tcp://fit-l2:4840", "nodeId": "ns=2;s=FIT-L2.LastTest",
                          "value": {"Test": "Bubble point, pre-use post-sterilisation", "Filter": "0.2 µm PES, lot F-88213",
                                    "Result_bar": bp, "Limit_bar": "≥ 3.45", "Verdict": "PASS"},
                          "statusCode": "Good", "sourceTimestamp": iso(self.t)}, "opc.tcp://fit-l2:4840/FIT-L2/LastTest")

    def m06_fill_response(self, ebr):
        f = ebr.filler
        self.send("M06", {"server": "opc.tcp://filler-l2:4840", "event": "JobResponse",
                          "JobResponse": {"JobResponseID": "24-117-UP5-R1", "JobOrderID": "24-117-UP5", "EndTime": iso(self.t),
                                          "JobState": {"StateText": "Ended.Completed"},
                                          "JobResponseData": [{"ID": "FillDuration_h", "Value": f["hours"]},
                                                              {"ID": "WeightChecks", "Value": len(ebr.checks)}]},
                          "packml": {"UnitMode": "Production", "CurrentState": "COMPLETE",
                                     "Admin": {"ProdProcessedCount": f["filled"], "ProdDefectiveCount": f["rejected"]}}},
                  "opc.tcp://filler-l2:4840/FILLER-L2/JobResponse")
