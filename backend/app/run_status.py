"""runs.status 词表的唯一事实来源。

状态流转：running → done / cancelled / error。
不要在业务代码里散写裸字符串；与 roles.py 同款 str 混入，
与库中已存值逐一相等。写库边界统一转 .value：
str(member) 会得到 "RunStatus.DONE"，不能直接拼进 SQL / 日志。
"""

from enum import Enum


class RunStatus(str, Enum):
    RUNNING = "running"
    DONE = "done"
    CANCELLED = "cancelled"
    ERROR = "error"
