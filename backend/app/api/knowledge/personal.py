"""个人知识库路由聚合。"""

from fastapi import APIRouter

from . import actions, imports, personal_pages, personal_taxonomy

router = APIRouter()
router.include_router(personal_pages.router)
router.include_router(personal_taxonomy.router)
router.include_router(imports.router)
router.include_router(actions.router)
