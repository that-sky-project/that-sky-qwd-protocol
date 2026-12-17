# @that-sky/qwd-protocol

QWD 房间管理器（`that-sky-xysky-udp-room-authority`）与 XYSKY UDP 房间节点
（`that-sky-xysky-udp-team`）之间的**控制面协议**单一真相源。

两侧都直接 import 这个包，因此不可能再出现「管理器认为 `INTERNAL` 是 5999、节点认为是 5000」
这类协议漂移。

## 协议 v2：节点推送的房间镜像

房间节点对自己的状态权威；管理器是副本。v2 不再让管理器维护一串零散事件的最终一致，
而是由节点按连接发布**一条有序的镜像流**，管理器逐帧复刻，失步即强制重置。

### 帧类型（首字段 `_tag` 判别，`v: 2`）

| 方向 | 帧 | 语义 |
| --- | --- | --- |
| 节点 → 管理器 | `hello` | 房间身份与公网 UDP 端点；每次连接首先发送 |
| 节点 → 管理器 | `snapshot` | 完整房间状态，任何旧基线都整体替换 |
| 节点 → 管理器 | `delta` | 自 `baseSeq` 起的增量，必须严格 `baseSeq + 1` |
| 节点 → 管理器 | `notify` | 不带序号的状态提示（迁移结果、排空、预留过期等） |
| 节点 → 管理器 | `ack` | 回显一个命令 `id` 的结果 |
| 节点 → 管理器 | `pong` | 回答管理器的 `ping`，回显 `echo` 便于测 RTT |
| 管理器 → 节点 | `command` | 关联命令，`id` 为正整数 |
| 管理器 → 节点 | `ping` | 存活探针与往返延迟测量 |

### 序号与失步重置

每个房间、每条连接一个序号空间：

- `snapshot` 永远生效：整表替换玩家与占用，并建立新的 `seq` 基线；
- `delta` 仅在 `baseSeq === lastSeq` 且 `seq === baseSeq + 1` 时生效；
- 不满足即判定**失步**：管理器不静默修补，而是发 `room.resync` 命令要求全新快照，
  并在此前拒绝基于该房间做规划（`telemetryGapRooms` 指标可见）；
- 每次连接建立、房间 id 冲突重新生成、`room.resync` 都会触发全新快照。

### 设计约束

1. **容量不可配置。** `ROOM_CAPACITY = 8` 是游戏结构本身，schema 用 `Schema.Literal(8)`
   收窄，节点上报任何其他容量都会被拒绝。
2. **命令 id 从 1 开始。** `0` 被保留，节点因此永远不会把命令误认成 ACK。
3. **身份必须有世代。** `PlayerObservation` 携带 `sessionId` 与 `lvSeq`；`lvSeq` 是单字节，
   比较必须用 `levelSequenceDelta` 做环绕感知。
4. **客户端只能拿 IPv4。** 公告端点允许域名，但 `ResolvedUdpEndpoint` 只能是 IPv4 字面量。
5. **租约以节点为准。** 预留命令的 ACK 必须带 `expiresAt`，管理器不得自造期限。
6. **提示不改镜像。** `notify` 是无序旁路信号；它可以让管理器更新事务状态，但永远不能
   改动镜像基线与序号。

## 用法

```ts
import { Schema } from 'effect'
import { NodeFrame, ManagerFrame, ResultCode } from '@that-sky/qwd-protocol'

const decodeNode = Schema.decodeUnknownResult(NodeFrame)
const parsed = decodeNode(JSON.parse(text))
if (parsed._tag === 'Success') {
  // parsed.success 已按 _tag 收窄
}
```

## 开发

```bash
npm install
npm run typecheck
npm test
```
