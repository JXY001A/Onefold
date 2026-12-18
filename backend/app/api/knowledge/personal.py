"""个人知识库路由聚合。"""

from fastapi import APIRouter

from . import actions, edit_batches, imports, personal_pages, personal_taxonomy, public_pages, share

router = APIRouter()
router.include_router(personal_pages.router)
router.include_router(personal_taxonomy.router)
router.include_router(imports.router)
router.include_router(actions.router)
router.include_router(public_pages.router)
router.include_router(edit_batches.router)
router.include_router(share.router)
