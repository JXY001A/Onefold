"""知识库业务异常（携带 HTTP 状态码）。"""


class KnowledgeError(ValueError):
    status = 400


class KnowledgeNotFound(KnowledgeError):
    status = 404


class KnowledgeConflict(KnowledgeError):
    status = 409
