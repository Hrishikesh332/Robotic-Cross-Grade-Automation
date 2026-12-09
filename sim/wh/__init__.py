"""The warehouse domain, as modules with one job each.

    master.py     location hierarchy, zones, conditions, GS1 identifiers
    rules.py      GMP rule gates (pure functions)
    ledger.py     quants, handling units, seals, hash-chained movements
    tasks.py      warehouse tasks and their lifecycle
    transport.py  the transport-order contract
    service.py    Warehouse: the one entry point for the WMS layer and the scenario
    db.py         SQLite tables and the recorder that writes every change as it happens
"""
from .service import Warehouse

__all__ = ["Warehouse"]
