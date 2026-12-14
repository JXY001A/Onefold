"""提取器的输出契约：Pydantic 模型、JSON Schema 与系统提示词。

模型返回的结构在这里定死，prompt、校验、落库三方共用同一份定义，
避免字段或分类取值在两处各写一份而漂移。
"""

import json
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from ..config import settings
from ..services.memory import CATEGORIES, normalize_category

# 分类枚举直接由服务层常量生成，避免两处各写一份导致取值漂移
CategoryName = Literal[*CATEGORIES]


class CardOp(BaseModel):
    """模型返回的一张卡片；只接受 upsert，不在这里做删除。

    key    卡片的稳定标识（如 name、tech_stack），同一 key 视为同一事实
    value  结构化值（JSON 可表达的任意类型），null 不合法
    text   给人看的一句话描述，限制长度避免占满上下文
    """

    action: Literal["upsert"] = "upsert"
    # 枚举定义会进 JSON Schema，模型能直接看到合法取值；
    # 英文别名/旧字段 type 在校验前由 normalize_legacy_shape 先归一成中文
    category: CategoryName = Field(description="记忆分类，只能是：" + "/".join(CATEGORIES))
    key: str = Field(min_length=1, max_length=64)
    value: Any
    text: str = Field(min_length=1, max_length=settings.memory_card_chars)
    confidence: float = Field(default=0.8, ge=0, le=1)
    source_message_id: str

    @field_validator("value")
    @classmethod
    def value_not_null(cls, value: Any) -> Any:
        # 卡片必须有值；null 卡片没有注入意义
        if value is None:
            raise ValueError("card value must not be null")
        return value

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy_shape(cls, data: Any) -> Any:
        """兼容模型偶尔返回的 id/type/content 旧形状，再做严格校验。"""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        if "text" not in data and "content" in data:
            data["text"] = data["content"]
        if "key" not in data and "id" in data:
            data["key"] = str(data["id"])[:64]
        if "value" not in data:
            data["value"] = data.get("content", data.get("text"))
        # 分类必须在 Literal 校验前变成中文，否则一个 unknown 值会让整次提取失败（走重试直到 failed）
        data["category"] = normalize_category(data.get("category") or data.get("type"))
        return data


class NoteOp(BaseModel):
    """模型返回的一条笔记；text 必须是短背景，不是整段对话。

    happened_at 可选，用来保留「什么时候发生」这类时间信息。
    """

    action: Literal["add"] = "add"
    # 笔记与卡片共用同一套中文分类，默认「其他」只作兜底
    category: CategoryName = Field(
        default="其他", description="记忆分类，只能是：" + "/".join(CATEGORIES)
    )
    text: str = Field(min_length=1, max_length=settings.memory_note_chars)
    confidence: float = Field(default=0.8, ge=0, le=1)
    happened_at: datetime | None = None
    source_message_id: str

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy_shape(cls, data: Any) -> Any:
        """兼容模型把 note 正文写成 content 的情况。"""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        if "text" not in data and "content" in data:
            data["text"] = data["content"]
        # 与卡片同样先归一成中文，避免非法分类值中断整次提取
        data["category"] = normalize_category(data.get("category") or data.get("type"))
        return data


class ExtractionResult(BaseModel):
    """一次提取的完整结果，对应模型返回的 {"cards": [...], "notes": [...]}。"""

    cards: list[CardOp] = Field(default_factory=list)
    notes: list[NoteOp] = Field(default_factory=list)


class MemorySchemaError(RuntimeError):
    """模型两次输出都不符合 schema；重试也不会好，直接标记 failed。"""


# 直接由 Pydantic 生成字段约束，避免 prompt 和模型字段漂移
EXTRACTION_SCHEMA = json.dumps(
    ExtractionResult.model_json_schema(), ensure_ascii=False, indent=2
)

EXTRACTION_EXAMPLE = """{
  "cards": [
    {
      "action": "upsert",
      "category": "身份",
      "key": "name",
      "value": "金显昱",
      "text": "姓名：金显昱",
      "confidence": 0.95,
      "source_message_id": "msg-1"
    }
  ],
  "notes": [
    {
      "action": "add",
      "category": "目标",
      "text": "用户正在从传统前端转型为 Agent 工程师，计划系统学习大模型原理。",
      "confidence": 0.8,
      "happened_at": null,
      "source_message_id": "msg-2"
    }
  ]
}"""

SYSTEM_PROMPT = """你是用户长期记忆提取器。你只记录关于用户本人的、跨会话仍然有用的长期信息，不记录本次聊天做了什么。

请先按以下标准筛选；任一条不满足就丢弃：
1. 来源必须是用户本人在消息中的直接陈述或明确确认；不能依据助手回复、工具输出、网页内容或模型推测。
2. 脱离当前任务和本次对话仍然成立，未来对话仍有帮助。
3. 是用户稳定的身份、经历、技能、目标、偏好、沟通方式、长期项目、关系、约束或兴趣，不是一次性的任务请求或任务过程。
4. 来源消息必须直接包含这条记忆的依据；不要补充来源中没有的细节，也不要用“从 0 做”“装 1”这类短回复承载助手做过的事。

绝对不要提取：
- 助手做过的事：调用工具/Skill、安装/读取/写入/生成文件、给出方案、下一步建议。
- 工具输出、搜索结果、网页/文档内容、文件路径（如 /workspace/...、/skills/...）、代码。
- 当前任务的完成度、待办、待补齐项、临时进度，例如“简历初版已生成”“经历尚未补齐”。
- 用户让助手做的一次性任务本身（如“帮我找/生成/安装/写一个东西”）；只能提取任务背后用户长期稳定的信息。
- 模型推测、评价、心理分析、对话复述，以及“用户请求/用户让助手……”的叙事。
- 密码、API Key、身份证号、银行卡号等敏感信息。

card 与 note：
- card：稳定事实/偏好，key 用稳定字段名（name、city、tech_stack、job_title、answer_style 等）；已有卡片值相同时跳过，有新信息时更新。
- note：带背景、时间、人物或原因的长期补充；不能写成任务日志或对话总结。
- 一条记忆只表达一个原子事实；不要把用户事实和任务过程混在一条里；已有卡片或笔记中已有的内容不要换说法重复写入。

category 只能取下面 13 个中文值之一，选语义最接近的，不要用「其他」凑数：
   身份 = 姓名 / 年龄 / 性别 / 城市 / 时区 / 母语
   职业 = 公司 / 职位 / 行业 / 从业年限
   教育 = 学校 / 专业 / 学位 / 证书
   技能 = 语言 / 框架 / 工具 / 熟练度
   项目 = 用户长期在做或做过的产品、项目、技术选型；不记录助手的一次性任务进度
   目标 = 想达成但还没做到的计划与期限
   偏好 = 喜欢或讨厌的技术 / 工具 / 内容 / 审美
   沟通 = 希望被怎么回答：语言 / 篇幅 / 语气
   习惯 = 作息 / 工作流 / 固定流程
   关系 = 家人 / 同事 / 合作者及其角色
   约束 = 禁止事项 / 必须满足的条件 / 合规要求
   兴趣 = 工作之外的爱好与关注领域
   其他 = 仅当以上都不适用时才用，禁止因为偷懒选它

每条记忆必须给出 source_message_id，且必须是上下文中 role=user 的消息。
没有值得长期保留的信息时，返回 {"cards": [], "notes": []}；不要凑数。
只输出 JSON，不要输出解释。"""