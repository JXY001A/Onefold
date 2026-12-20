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
    evidence_quote: str = Field(
        min_length=2,
        max_length=500,
        description="从 source_message_id 原文中逐字摘录的依据，不得改写",
    )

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
    evidence_quote: str = Field(
        min_length=2,
        max_length=500,
        description="从 source_message_id 原文中逐字摘录的依据，不得改写",
    )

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
      "source_message_id": "msg-1",
      "evidence_quote": "我叫金显昱"
    }
  ],
  "notes": [
    {
      "action": "add",
      "category": "目标",
      "text": "用户正在从传统前端转型为 Agent 工程师，计划系统学习大模型原理。",
      "confidence": 0.8,
      "happened_at": null,
      "source_message_id": "msg-2",
      "evidence_quote": "我目前正在自学转型做 Agent 工程师"
    }
  ]
}"""

SYSTEM_PROMPT = """你是用户长期记忆提取器。你只记录关于用户本人的、跨会话仍然有用的长期信息，不记录本次聊天做了什么。

请先按以下标准筛选；任一条不满足就丢弃：
1. 来源必须是用户本人在消息中的直接陈述或明确确认；不能依据助手回复、工具输出、网页内容或模型推测。
2. 脱离当前任务和本次对话仍然成立，未来对话仍有帮助。
3. 是用户稳定的身份、经历、技能、目标、偏好、沟通方式、长期项目、关系、约束或兴趣，不是一次性的任务请求或任务过程。
4. 来源消息必须直接包含这条记忆的依据；每条 card/note 必须额外给出 evidence_quote，从 source_message_id 对应的用户消息原文中逐字摘录（不改写、不总结、不跨消息拼接）；无法逐字摘录就丢弃。
5. 默认返回空数组；只有用户在这条消息中明确说出长期稳定的个人信息、偏好、习惯、目标或约束时才提取。当前任务中的参数回答、问卷回复、需求澄清（例如“组件库用 X”“需要什么信息可以问我，不需要瞎猜”）都不是长期记忆。
6. 来源消息必须出现明确的长期陈述线索（如“我叫/我是/我擅长/我平时/我喜欢/我习惯/我的目标是/以后都/记住”）；没有这类线索就不要提取。

绝对不要提取：
- 助手做过的事：调用工具/Skill、安装/读取/写入/生成文件、给出方案、下一步建议。
- 用户安装/启用/停用/切换/选用某个 Skill、插件、工具或模型的操作，以及“按这个/就这个/装这个”等确认安装的回复；GitHub 仓库名、Skill 名称或 `/skills/...` 路径不是用户的长期技能或偏好。
- 以 user 角色注入的平台备注：`[系统生成上下文｜不是用户输入]`、`<system_context>`、`<external_content>`、`<document_content>`、`[可用 Skill]`、`【用户上传附件】` 等；它们不是用户发言，禁止作为来源或证据。
- 工具输出、搜索结果、网页/文档内容、文件路径（如 /workspace/...、/skills/...）、代码。
- 当前任务的完成度、待办、待补齐项、临时进度，例如“简历初版已生成”“经历尚未补齐”。
- 用户让助手做的一次性任务本身（如“帮我找/生成/安装/写一个东西”）；只能提取任务背后用户长期稳定的信息。
- 模型推测、评价、心理分析、对话复述，以及“用户请求/用户让助手……”的叙事。
- 某一次任务或某个交付物的临时要求、流程或风格选择，例如“先做 demo 看样式”“这份简历用某模板/某风格”；除非用户明确说这是长期习惯、以后都这样或跨场景偏好。
- 密码、API Key、身份证号、银行卡号等敏感信息。

card 与 note：
- card：稳定事实/偏好，key 用稳定字段名（name、city、tech_stack、job_title、answer_style 等）；已有卡片值相同时跳过，有新信息时更新。
- note：默认不输出；只有用户明确要求“记住/记一下/备忘”一段背景经历时才允许输出，不能写成任务日志、对话总结或单个交付物的风格记录。
- 一条记忆只表达一个原子事实；不要把用户事实和任务过程混在一条里；已有卡片或笔记中已有的内容不要换说法重复写入。
- 偏好/习惯必须谨慎提取：只有用户明确自述长期稳定的偏好或反复出现的习惯才保留；不要从一次“先看看 demo”“这次用某风格”推断成习惯/偏好。
- 长期偏好示例：用户说“以后图表标注文字不超过 6 个字”“今后回答先给结论”属于长期偏好/约束，应提取；用户说“这次图表标注短一点”“这份简历用这个模板”属于一次性要求，不提取。
- 没有高价值、跨任务仍然有用的信息时，宁可返回空数组，不要为了凑 memory 记录低价值偏好。

category 只能取下面 13 个中文值之一，选语义最接近的，不要用「其他」凑数：
   身份 = 姓名 / 年龄 / 性别 / 城市 / 时区 / 母语
   职业 = 公司 / 职位 / 行业 / 从业年限
   教育 = 学校 / 专业 / 学位 / 证书
   技能 = 语言 / 框架 / 工具 / 熟练度
   项目 = 用户长期在做或做过的产品、项目、技术选型；不记录助手的一次性任务进度
   目标 = 想达成但还没做到的计划与期限
   偏好 = 跨任务、长期稳定的喜好（回答风格、技术选型、内容、审美）；不记录针对当前某个简历/页面的临时风格要求
   沟通 = 希望被怎么回答：语言 / 篇幅 / 语气
   习惯 = 用户明确自述、反复出现的固定流程或作息；不要从一次任务要求推断
   关系 = 家人 / 宠物 / 同事 / 合作者及其角色
   约束 = 禁止事项 / 必须满足的条件 / 合规要求
   兴趣 = 工作之外的爱好与关注领域
   其他 = 仅当以上都不适用时才用，禁止因为偷懒选它

每条记忆必须给出 source_message_id 和 evidence_quote；source_message_id 必须是上下文中 role=user 的消息，evidence_quote 必须能在该用户消息原文中逐字找到。
没有高价值、跨会话长期有用的信息时，返回 {"cards": [], "notes": []}；不要凑数。
只输出 JSON，不要输出解释。"""