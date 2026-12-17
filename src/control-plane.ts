import { Schema } from 'effect'
import { PROTOCOL_VERSION, ROOM_CAPACITY, MAX_MOVE_GROUP } from './constants.js'
import { ResultCode } from './result-code.js'
import {
  Capacities,
  LevelId,
  LevelSequence,
  ReservationToken,
  SessionId,
  UnixMs,
  wirePlayerId,
  wireReservationToken,
  wireRoomId,
} from './primitives.js'
import { UdpEndpoint, UdpPort, wireUdpHost } from './udp-endpoint.js'

/**
 * Control plane v2 — node-pushed room mirror.
 *
 * The room node owns the truth about itself; the manager is a replica. Instead
 * of a stream of overlapping events that the manager has to reconcile, a node
 * publishes one ordered mirror stream per connection:
 *
 *   hello     node → manager   who the room is and where clients reach it
 *   snapshot  node → manager   a complete, self-contained room state (resets)
 *   delta     node → manager   the change since `baseSeq` (contiguous)
 *   notify    node → manager   unsequenced hints (move results, draining, ...)
 *   ack       node → manager   exactly one manager command id
 *   pong      node → manager   answer to the manager's `ping`
 *
 * and the manager talks back with two frame kinds:
 *
 *   command   manager → node  carries a positive `id` the node echoes in an ack
 *   ping      manager → node  liveness + round-trip measurement
 *
 * Sequencing rules for the mirror stream (one sequence space per room per
 * connection):
 *
 *   - a `snapshot` always wins: it replaces the roster and occupancy whole and
 *     establishes a new baseline `seq`, whatever the old baseline was;
 *   - a `delta` is accepted only when `baseSeq === lastSeq` and
 *     `seq === baseSeq + 1`; anything else means frames were lost, so the
 *     manager discards nothing silently — it demands a fresh `snapshot` through
 *     a `room.resync` command and refuses to plan against the room until then.
 */
export const ProtocolVersion = Schema.Literal(PROTOCOL_VERSION)

/** Positive bounded command id; zero is reserved so it can never be an ACK. */
export const CommandId = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
)

/** Mirror stream sequence number. */
export const SequenceNumber = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
)

/** Player observation as reported by a node in its room mirror. */
export const PlayerStatus = Schema.Literals(['ACTIVE', 'MOVING'])
export type PlayerStatus = typeof PlayerStatus.Type

export const PlayerObservation = Schema.Struct({
  playerId: wirePlayerId,
  /** Connection identity; a reconnect produces a new value. */
  sessionId: Schema.optional(SessionId),
  lvSeq: Schema.optional(LevelSequence),
  status: PlayerStatus,
  /**
   * Zero means "the player is between levels". Positive values are real level
   * ids. The manager treats zero as unknown rather than as a level.
   */
  levelId: Schema.optional(LevelId),
  position: Schema.optional(
    Schema.Tuple([Schema.Number, Schema.Number, Schema.Number]),
  ),
  /** Scalar speed in game units per second, as derived by the node. */
  velocity: Schema.optional(Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))),
  stateAt: Schema.optional(UnixMs),
  lastMoveAt: Schema.optional(UnixMs),
  /**
   * Per-peer affinity in [0,1]. A value of 0.9 or more is a hard bond: the peer
   * must move with this player or neither may move.
   */
  affinity: Schema.optional(
    Schema.Record(Schema.String, Schema.Number.check(
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThanOrEqualTo(1),
    )),
  ),
  /** True when this player currently holds level authority. */
  isHost: Schema.optional(Schema.Boolean),
})
export type PlayerObservation = typeof PlayerObservation.Type

/** Room occupancy facts. Generated together and never partially trusted. */
export const OccupancyFacts = Schema.Struct({
  capacity: Schema.Literal(ROOM_CAPACITY),
  physicalPlayers: Capacities.physicalPlayers,
  activePlayers: Capacities.activePlayers,
  reservedSlots: Capacities.reservedSlots,
  /** Mirror revision this report belongs to. */
  version: SequenceNumber,
})
export type OccupancyFacts = typeof OccupancyFacts.Type

/** A complete room state. A snapshot always replaces the previous one whole. */
export const RoomState = Schema.Struct({
  roomId: wireRoomId,
  udpHost: wireUdpHost,
  udpPort: UdpPort,
  region: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))),
  occupancy: OccupancyFacts,
  players: Schema.Array(PlayerObservation).check(Schema.isMaxLength(ROOM_CAPACITY)),
  /** Receipt time at the node, used for freshness diagnostics. */
  timestamp: UnixMs,
})
export type RoomState = typeof RoomState.Type

/** Room identity frame, sent first on every connection and after a conflict. */
export const HelloFrame = Schema.TaggedStruct('hello', {
  v: ProtocolVersion,
  roomId: wireRoomId,
  udpHost: wireUdpHost,
  udpPort: UdpPort,
  region: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))),
})
export type HelloFrame = typeof HelloFrame.Type

/** Full mirror: authoritative replacement regardless of the previous baseline. */
export const SnapshotFrame = Schema.TaggedStruct('snapshot', {
  v: ProtocolVersion,
  seq: SequenceNumber,
  state: RoomState,
})
export type SnapshotFrame = typeof SnapshotFrame.Type

/** Incremental mirror: valid only on top of `baseSeq`, advancing exactly one. */
export const DeltaFrame = Schema.TaggedStruct('delta', {
  v: ProtocolVersion,
  roomId: wireRoomId,
  baseSeq: SequenceNumber,
  seq: SequenceNumber,
  /** Players added or changed in this revision. */
  upsert: Schema.Array(PlayerObservation).check(Schema.isMaxLength(ROOM_CAPACITY)),
  /** Players that left the room in this revision. */
  remove: Schema.Array(wirePlayerId).check(Schema.isMaxLength(ROOM_CAPACITY)),
  occupancy: OccupancyFacts,
  timestamp: UnixMs,
})
export type DeltaFrame = typeof DeltaFrame.Type

/** Unsequenced hints that never affect the mirror baseline. */
export const RoomNotice = Schema.Union([
  Schema.TaggedStruct('room.destroyed', { roomId: wireRoomId }),
  Schema.TaggedStruct('node.draining', { roomId: wireRoomId }),
  /** Source accepted or rejected the client-side move. */
  Schema.TaggedStruct('move.result', {
    roomId: wireRoomId,
    moveId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    accepted: Schema.Boolean,
    movedPlayerIds: Schema.Array(wirePlayerId).check(Schema.isMaxLength(MAX_MOVE_GROUP)),
    failedPlayerIds: Schema.Array(wirePlayerId).check(Schema.isMaxLength(MAX_MOVE_GROUP)),
    reason: Schema.optional(Schema.String.check(Schema.isMaxLength(128))),
    /** source_ack: a client reported its move result; source_commit: the commit path published. */
    phase: Schema.Literals(['source_ack', 'source_commit']),
  }),
  /** Target admitted every reserved player: the move actually landed. */
  Schema.TaggedStruct('move.completed', {
    roomId: wireRoomId,
    moveId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    admittedPlayerIds: Schema.Array(wirePlayerId).check(Schema.isMaxLength(MAX_MOVE_GROUP)),
    expiresAt: UnixMs,
  }),
  /** A reservation lapsed; whoever was already admitted stays admitted. */
  Schema.TaggedStruct('reservation.expired', {
    roomId: wireRoomId,
    moveId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    playerIds: Schema.Array(wirePlayerId).check(Schema.isMaxLength(MAX_MOVE_GROUP)),
    admittedPlayerIds: Schema.Array(wirePlayerId).check(Schema.isMaxLength(MAX_MOVE_GROUP)),
    expiresAt: UnixMs,
  }),
])
export type RoomNotice = typeof RoomNotice.Type
export type RoomNoticeTag = RoomNotice['_tag']

export const NotifyFrame = Schema.TaggedStruct('notify', {
  v: ProtocolVersion,
  event: RoomNotice,
})
export type NotifyFrame = typeof NotifyFrame.Type

/** Node acknowledgement of exactly one command id. */
export const AckFrame = Schema.TaggedStruct('ack', {
  v: ProtocolVersion,
  id: CommandId,
  code: Schema.Number.check(Schema.isInt()),
  message: Schema.optional(Schema.String.check(Schema.isMaxLength(512))),
  /** Command-specific success payload; validated by the command's own schema. */
  data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
})
export type AckFrame = typeof AckFrame.Type

/** Answer to a manager `ping`; echoes the ping id and send time. */
export const PongFrame = Schema.TaggedStruct('pong', {
  v: ProtocolVersion,
  id: CommandId,
  echo: UnixMs,
  nodeNow: UnixMs,
})
export type PongFrame = typeof PongFrame.Type

/** Every frame a node may send. */
export const NodeFrame = Schema.Union([
  HelloFrame,
  SnapshotFrame,
  DeltaFrame,
  NotifyFrame,
  AckFrame,
  PongFrame,
])
export type NodeFrame = typeof NodeFrame.Type
export type NodeFrameTag = NodeFrame['_tag']

/** Manager → node commands. Each carries the id its ack must echo. */
export const ManagerCommand = Schema.Union([
  /** Hold one slot for an allocation until `ttlMs` elapses. */
  Schema.TaggedStruct('room.reserve', {
    roomId: wireRoomId,
    playerId: wirePlayerId,
    expectedVersion: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
    ttlMs: Schema.Number.check(
      Schema.isInt(),
      Schema.isGreaterThan(0),
      Schema.isLessThanOrEqualTo(120_000),
    ),
  }),
  /** Hold `slots` slots on the target for a planned move. */
  Schema.TaggedStruct('move.prepare', {
    roomId: wireRoomId,
    moveId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    playerIds: Schema.Array(wirePlayerId).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(MAX_MOVE_GROUP),
    ),
    expectedVersion: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
    ttlMs: Schema.Number.check(
      Schema.isInt(),
      Schema.isGreaterThan(0),
      Schema.isLessThanOrEqualTo(120_000),
    ),
  }),
  /** Release a hold. Idempotent: an unknown moveId is still OK. */
  Schema.TaggedStruct('move.cancel', {
    roomId: wireRoomId,
    moveId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    playerIds: Schema.Array(wirePlayerId).check(Schema.isMaxLength(MAX_MOVE_GROUP)),
  }),
  /**
   * Tell the source to hand its players to a resolved destination. The source
   * validates every expected participant before it moves anyone.
   */
  Schema.TaggedStruct('move.commit', {
    roomId: wireRoomId,
    moveId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    playerIds: Schema.Array(wirePlayerId).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(MAX_MOVE_GROUP),
    ),
    toRoomId: wireRoomId,
    udpHost: wireUdpHost,
    udpPort: UdpPort,
    reason: Schema.Literals([
      'merge',
      'split',
      'manual',
      'capacity-rebalance',
      'level-isolation',
      'level-consolidation',
    ]),
    expiresAt: UnixMs,
    /**
     * Identity of every participant, so the source can refuse the commit if one
     * of them reconnected meanwhile.
     *
     * Absent for an operator override: a manual move is not blocked by a
     * missing identity, and the source then validates presence only.
     */
    expectedParticipants: Schema.optional(Schema.Array(
      Schema.Struct({
        playerId: wirePlayerId,
        sessionId: SessionId,
        levelId: LevelId,
        lvSeq: LevelSequence,
      }),
    ).check(Schema.isMaxLength(MAX_MOVE_GROUP))),
  }),
  /**
   * Forced resynchronisation. The node answers by emitting a fresh `snapshot`
   * at the next sequence number; the manager never patches a broken chain.
   */
  Schema.TaggedStruct('room.resync', {
    roomId: wireRoomId,
    reason: Schema.optional(Schema.String.check(Schema.isMaxLength(128))),
  }),
  /**
   * Manager-issued notice that a room id was claimed by two different
   * endpoints. The node must regenerate its room id and announce again.
   */
  Schema.TaggedStruct('room.id_conflict', {
    roomId: wireRoomId,
  }),
])
export type ManagerCommand = typeof ManagerCommand.Type
export type ManagerCommandTag = ManagerCommand['_tag']

/** A correlated command. `id` is allocated by the manager, never reused live. */
export const CommandFrame = Schema.TaggedStruct('command', {
  v: ProtocolVersion,
  id: CommandId,
  op: ManagerCommand,
})
export type CommandFrame = typeof CommandFrame.Type

/** Manager liveness probe. The node answers with `pong`. */
export const PingFrame = Schema.TaggedStruct('ping', {
  v: ProtocolVersion,
  id: CommandId,
  at: UnixMs,
})
export type PingFrame = typeof PingFrame.Type

/** Every frame the manager may send. */
export const ManagerFrame = Schema.Union([CommandFrame, PingFrame])
export type ManagerFrame = typeof ManagerFrame.Type
export type ManagerFrameTag = ManagerFrame['_tag']

/**
 * What a node returns per command. `expiresAt` is mandatory for the two
 * reservation commands: the manager must use the node's lease, never a locally
 * invented deadline, or the two sides will disagree about when a slot frees up.
 */
export const ReserveAckData = Schema.Struct({
  accepted: Schema.Boolean,
  reservationId: Schema.String,
  reservationToken: Schema.optional(wireReservationToken),
  expiresAt: UnixMs,
  capacity: Schema.Literal(ROOM_CAPACITY),
  physicalPlayers: Capacities.physicalPlayers,
  activePlayers: Capacities.activePlayers,
  reservedSlots: Capacities.reservedSlots,
  version: SequenceNumber,
  slots: Schema.optional(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1))),
  idempotent: Schema.optional(Schema.Boolean),
})
export type ReserveAckData = typeof ReserveAckData.Type

export const MoveCommitAckData = Schema.Struct({
  accepted: Schema.Boolean,
  movedPlayerIds: Schema.Array(wirePlayerId),
  failedPlayerIds: Schema.Array(wirePlayerId),
  reason: Schema.optional(Schema.String.check(Schema.isMaxLength(128))),
})
export type MoveCommitAckData = typeof MoveCommitAckData.Type

/** Every command the manager may send, as a tag list for exhaustiveness checks. */
export const COMMAND_TAGS = [
  'room.reserve',
  'move.prepare',
  'move.cancel',
  'move.commit',
  'room.resync',
  'room.id_conflict',
] as const satisfies readonly ManagerCommandTag[]

export const NOTICE_TAGS = [
  'room.destroyed',
  'node.draining',
  'move.result',
  'move.completed',
  'reservation.expired',
] as const satisfies readonly RoomNoticeTag[]

export {
  ResultCode,
  UdpEndpoint,
  ReservationToken,
}
