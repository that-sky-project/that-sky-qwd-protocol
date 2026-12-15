# @that-sky/qwd-protocol

QWD 房间管理器（`that-sky-xysky-udp-room-authority`）与 XYSKY UDP 房间节点
（`that-sky-xysky-udp-team`）之间的**控制面协议**单一真相源。

两侧都直接 import 这个包，因此不可能再出现「管理器认为 `INTERNAL` 是 5999、节点认为是 5000」
这类协议漂移。

## 设计约束

1. **容量不可配置。** `ROOM_CAPACITY = 8` 是游戏结构本身，schema 用 `Schema.Literal(8)`
   收窄，节点上报任何其他容量都会被拒绝。
2. **命令 id 从 1 开始。** `0` 被保留，节点因此永远不会把命令误认成 ACK。
3. **身份必须有世代。** `player.join` 强制要求 `sessionId` 与 `lvSeq`；缺失即拒绝，不再有
   「伪会话」兜底。`lvSeq` 是单字节，比较必须用 `levelSequenceDelta` 做环绕感知。
4. **客户端只能拿 IPv4。** 公告端点允许域名，但 `ResolvedUdpEndpoint` 只能是 IPv4 字面量。
5. **租约以节点为准。** 预留命令的 ACK 必须带 `expiresAt`，管理器不得自造期限。

## 用法

```ts
import { Schema } from 'effect'
import { NodeEvent, ManagerCommand, ResultCode } from '@that-sky/qwd-protocol'

const decode = Schema.decodeUnknownResult(NodeEvent)
const parsed = decode(JSON.parse(text))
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
