"""Who may sign what: users, roles, signing rights per checkpoint, and training with a valid-until date.

A small crew: one person per role that signs in the flow, a flow controller, and one super admin. The super
admin is the only one who changes access (activates or deactivates a user, records training) or deletes a
stored run, and signs no GMP record (segregation of duties, EU GMP Annex 11 and 21 CFR Part 11).

The seed is the "access" section of site_data.json. The history store copies it into the run database
(users, roles, role_checkpoints, courses, training) and the scenario then checks against the database;
without a database it checks against the seed. Signatures are simulated: nobody is authenticated.

    acc = Access.from_site()
    acc.check("line-op-022", "1a", "2026-12-08")   # -> "line-op-022 (Line operator) may not sign 1a, ..."
    acc.check("wh-op-017", "1a", "2026-12-08")     # -> None
    acc.change("admin-001", "deactivate", "line-op-022", on="2026-12-08")   # -> (None, {"user": ..., "active": False})
"""
from __future__ import annotations

import datetime as _dt

from sitedata import DATA

SEED = DATA["access"]
CHECKPOINTS = [c["id"] for c in SEED["checkpoints"]]
EXPIRING_DAYS = 30      # training that runs out within this many days is flagged
ADMIN_ROLE = "SUPER-ADMIN"  # changes users and training, deletes stored runs; signs no GMP record
CHANGES = ("activate", "deactivate", "train")


def _date(d):
    return d if isinstance(d, _dt.date) else _dt.date.fromisoformat(str(d)[:10])


def _add_months(d, n):
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    last = (_dt.date(y + m // 12, m % 12 + 1, 1) - _dt.timedelta(days=1)).day
    return d.replace(year=y, month=m, day=min(d.day, last))


class Access:
    def __init__(self, roles, users, rights, courses, training, checkpoints=None):
        self.checkpoints = [dict(c) for c in (checkpoints or SEED["checkpoints"])]
        self.roles = {r["id"]: r for r in roles}
        self.users = {u["id"]: u for u in users}
        self.rights = {(r["role"], r["checkpoint"]): r for r in rights}
        self.courses = {c["id"]: c for c in courses}
        self.training = {}
        for t in training:      # the latest record per user and course counts
            k = (t["user"], t["course"])
            if k not in self.training or t["validUntil"] > self.training[k]["validUntil"]:
                self.training[k] = t

    @classmethod
    def from_site(cls):
        return cls(SEED["roles"], SEED["users"], SEED["rights"], SEED["courses"], SEED["training"], SEED["checkpoints"])

    @classmethod
    def from_db(cls, db):
        """Read the access tables of a store database (sqlite3 connection)."""
        q = lambda sql: [dict(zip([c[0] for c in cur.description], row)) for cur in [db.execute(sql)] for row in cur.fetchall()]
        roles = q("SELECT id, name, area FROM roles")
        users = [{**u, "active": bool(u["active"])} for u in q("SELECT id, name, role, active, note FROM users")]
        rights = q("SELECT role, checkpoint, course FROM role_checkpoints")
        courses = q("SELECT id, title, valid_months AS validMonths FROM courses")
        training = q("SELECT user, course, completed, valid_until AS validUntil FROM training")
        checkpoints = q("SELECT id, title, system, cmd FROM custody_checkpoints ORDER BY ord")
        return cls(roles, users, rights, courses, training, checkpoints)

    # ------------------------------------------------------------ questions
    def role_name(self, role_id):
        return self.roles.get(role_id, {}).get("name", role_id)

    def signers_of(self, cp):
        """Roles that may sign this checkpoint."""
        return [role for (role, c) in self.rights if c == cp]

    def check(self, user, cp, on):
        """None if the user may sign checkpoint cp on that date, otherwise the reason, in one sentence."""
        on = _date(on)
        u = self.users.get(user)
        if not user or u is None:
            return f"{user or 'no user'} is not a known user, so cannot sign {cp}"
        if not u.get("active", True):
            return f"{user} ({u['name']}) is deactivated and cannot sign {cp}"
        right = self.rights.get((u["role"], cp))
        if right is None:
            who = " or ".join(self.role_name(r) for r in self.signers_of(cp)) or "nobody"
            if u["role"] == ADMIN_ROLE:
                return f"{user} ({self.role_name(u['role'])}) administers access and signs no GMP record, the {who} signs {cp}"
            return f"{user} ({self.role_name(u['role'])}) may not sign {cp}, the {who} signs it"
        course = right.get("course")
        if course:
            title = self.courses.get(course, {}).get("title", course)
            t = self.training.get((user, course))
            if t is None:
                return f"{user} is not trained on {course} ({title}), which {cp} requires"
            until = _date(t["validUntil"])
            if until < on:
                return f"{user}'s training {course} ({title}) expired on {until.isoformat()}; {cp} requires it"
        return None

    def check_admin(self, user, what="delete runs"):
        """None if the user may administer (change access, delete a run), otherwise the reason."""
        u = self.users.get(user or "")
        if u is None:
            return f"{user or 'no user'} is not a known user"
        if not u.get("active", True):
            return f"{user} is deactivated"
        if u["role"] != ADMIN_ROLE:
            return f"{user} ({self.role_name(u['role'])}) may not {what}, the {self.role_name(ADMIN_ROLE)} does"
        return None

    def change(self, by, action, user, course=None, on=None):
        """Apply one access change by the super admin: 'activate' or 'deactivate' a user, or 'train' (record a
        course completed on that date, valid for the course's months). Returns (None, record) or (reason, None);
        the record is what the store writes and logs."""
        err = self.check_admin(by, "change access")
        if err:
            return err, None
        if action not in CHANGES:
            return f"unknown change {action!r}, use one of {', '.join(CHANGES)}", None
        u = self.users.get(user or "")
        if u is None:
            return f"{user or 'no user'} is not a known user", None
        if action == "deactivate" and user == by:
            return f"{by} may not deactivate themselves, the site would have no super admin", None
        if action in ("activate", "deactivate"):
            u["active"] = action == "activate"
            return None, {"user": user, "active": u["active"]}
        c = self.courses.get(course or "")
        if c is None:
            return f"{course or 'no course'} is not a known course", None
        done = _date(on)
        rec = {"user": user, "course": course, "completed": done.isoformat(),
               "validUntil": _add_months(done, int(c.get("validMonths") or 12)).isoformat()}
        k = (user, course)
        if k not in self.training or rec["validUntil"] >= self.training[k]["validUntil"]:
            self.training[k] = rec
        return None, rec

    def only_signer(self, user):
        """Checkpoints nobody else may sign today if this user is deactivated."""
        u = self.users.get(user or "")
        if u is None:
            return []
        cps = [c["id"] for c in self.checkpoints if (u["role"], c["id"]) in self.rights]
        return [cp for cp in cps if not any(o != user and o_u.get("active", True) and o_u["role"] == u["role"]
                                            for o, o_u in self.users.items())]

    def snapshot(self, on):
        """Users, roles, rights and training as plain data for the Admin page."""
        rows = self.training_rows(on)
        order = {"missing": 0, "expired": 0, "expiring": 1, "valid": 2}
        worst = {}
        for r in rows:          # the worst training state per user; a course the role needs and the user lacks is missing
            if r["user"] not in worst or order[r["state"]] < order[worst[r["user"]]]:
                worst[r["user"]] = r["state"]
        for u in self.users.values():
            for (role, cp), right in self.rights.items():
                if role == u["role"] and right.get("course") and (u["id"], right["course"]) not in self.training:
                    worst[u["id"]] = "missing"
        users = []
        for u in self.users.values():
            cps = [c["id"] for c in self.checkpoints if (u["role"], c["id"]) in self.rights]
            users.append({"id": u["id"], "name": u.get("name"), "role": u["role"], "roleName": self.role_name(u["role"]),
                          "active": bool(u.get("active", True)), "note": u.get("note"), "checkpoints": cps,
                          "admin": u["role"] == ADMIN_ROLE, "onlySigner": self.only_signer(u["id"]),
                          "canSign": [cp for cp in cps if self.check(u["id"], cp, on) is None],
                          "training": worst.get(u["id"])})
        return {
            "asOf": _date(on).isoformat(),
            "expiringDays": EXPIRING_DAYS,
            "adminRole": ADMIN_ROLE,
            "courses": [{"id": c["id"], "title": c.get("title"), "validMonths": c.get("validMonths")} for c in self.courses.values()],
            "checkpoints": self.checkpoints,
            "roles": [{**r, "users": sum(1 for u in self.users.values() if u["role"] == r["id"])} for r in self.roles.values()],
            "rights": [{"role": role, "checkpoint": cp, "course": r.get("course"),
                        "courseTitle": self.courses.get(r.get("course"), {}).get("title")} for (role, cp), r in self.rights.items()],
            "users": users,
            "training": rows,
        }

    def training_rows(self, on):
        """Every training record with its state on that date: valid, expiring (within EXPIRING_DAYS) or expired."""
        on = _date(on)
        out = []
        for (user, course), t in sorted(self.training.items(), key=lambda kv: kv[1]["validUntil"]):
            days = (_date(t["validUntil"]) - on).days
            state = "expired" if days < 0 else "expiring" if days <= EXPIRING_DAYS else "valid"
            cps = [cp for (role, cp), r in self.rights.items()
                   if r.get("course") == course and self.users.get(user, {}).get("role") == role]
            out.append({"user": user, "name": self.users.get(user, {}).get("name"), "course": course,
                        "title": self.courses.get(course, {}).get("title"), "completed": t.get("completed"),
                        "validUntil": t["validUntil"], "daysLeft": days, "state": state, "checkpoints": cps})
        return out
