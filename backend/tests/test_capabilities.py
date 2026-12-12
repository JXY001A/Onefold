"""能力层：角色映射与后端强制。"""

import pytest
from fastapi import HTTPException

from app.api.core.deps import Principal
from app.capabilities import (
    Capability,
    capabilities_for,
    has_capability,
    require_capability,
)
from app.roles import OwnerKind, Role


def _member() -> Principal:
    return Principal(OwnerKind.USER, "u1", Role.MEMBER)


def test_member_can_view_own_lab_but_not_admin():
    principal = _member()
    assert has_capability(principal, Capability.LAB_VIEW_OWN)
    assert not has_capability(principal, Capability.ADMIN_ACCESS)
    assert capabilities_for(principal) == ["lab_view_own"]


def test_superadmin_has_all_admin_capabilities():
    principal = Principal(OwnerKind.USER, "u2", Role.SUPERADMIN)
    assert has_capability(principal, Capability.ADMIN_ACCESS)
    assert has_capability(principal, Capability.LAB_VIEW_ALL)
    assert has_capability(principal, Capability.SPEC_EDIT)


def test_guest_has_no_capabilities():
    assert capabilities_for(Principal(OwnerKind.GUEST, "g1")) == []


def test_require_capability_rejects_member():
    checker = require_capability(Capability.ADMIN_ACCESS)
    with pytest.raises(HTTPException) as exc:
        checker(principal=_member())
    assert exc.value.status_code == 403
