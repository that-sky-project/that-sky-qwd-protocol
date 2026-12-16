import { Schema } from 'effect'
import { PROTOCOL_VERSION, ROOM_CAPACITY, MAX_MOVE_GROUP } from './constants.js'
import { ResultCode } from './result-code.js'
import {
  Capacities,
  LevelId,
  LevelSequence,
  PlayerId,
  ReservationToken,
  RoomId,
  SessionId,
  UnixMs,
  LevelSequence as LevelSequenceSchema,
  wireNodeId,
  wirePlayerId,
  wireReservationToken,
  wireRoomId,
} from './primitives.js'
import { UdpEndpoint, UdpPort, wireUdpHost } from './udp-endpoint.js'

/**
 * Every control-plane message is JSON text with a `v` version field and one
 * discriminator. Three shapes share that envelope:
 *
 *   event    node → manager, unsolicited state
 *   command  manager → node, carries an `id` that the node must echo in an ack
 *   ack      node → manager, answers exactly one command id
 *
 * They are distinguished by which fields are present, never by a wrapper
 * object, so a message can be routed with a single discriminator check.
 */

export const ProtocolVersion = Schema.Literal(PROTOCOL_VERSION)

/** Player observation as reported by a node in room telemetry. */
export const PlayerObservation = Schema.Struct({
  playerId: wirePlayerId,
  /** Connection identity; a reconnect produces a new value. */
  sessionId: Schema.optional(SessionId),
  lvSeq: Schema.optional(LevelSequence),
  status: Schema.Literals(['ACTIVE', 'MOVING']),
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

/** Room occupancy facts. These are generated together and never partially trusted. */
export const OccupancyFacts = Schema.Struct({
  capacity: Schema.optional(Schema.Literal(ROOM_CAPACITY)),
  physicalPlayers: Schema.optional(Capacities.physicalPlayers),
  activePlayers: Schema.optional(Capacities.activePlayers),
  reservedSlots: Schema.optional(Capacities.reservedSlots),
  /** Telemetry revision this report belongs to. */
  version: Schema.optional(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))),
  /** Share of capacity in use, used only for display and scoring hints. */
  load: Schema.optional(Schema.Number.check(
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(1),
  )),
})
export type OccupancyFacts = typeof OccupancyFacts.Type

/** Room as a node advertises it. */
export const RoomAdvertisement = Schema.Struct({
  roomId: wireRoomId,
  nodeId: wireNodeId,
  udpHost: wireUdpHost,
  udpPort: UdpPort,
  capacity: Schema.Literal(ROOM_CAPACITY),
  players: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(ROOM_CAPACITY),
  ),
  version: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  region: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))),
})
export type RoomAdvertisement = typeof RoomAdvertisement.Type

/**
 * Telemetry frame.
 *
 * A full frame is authoritative for the whole roster. A delta frame carries only
 * changed players plus removals and is valid only when its `baseSeq` equals the
 * last accepted `seq`; a gap means the manager must request `room.sync` rather
 * than accumulate an approximation.
 */
export const RoomTelemetry = Schema.Struct({
  roomId: wireRoomId,
  seq: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  kind: Schema.Literals(['full', 'delta']),
  baseSeq: Schema.optional(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))),
  removedPlayers: Schema.optional(
    Schema.Array(wirePlayerId).check(Schema.isMaxLength(ROOM_CAPACITY)),
  ),
  players: Schema.Array(PlayerObservation).check(Schema.isMaxLength(ROOM_CAPACITY)),
  physicalPlayers: Capacities.physicalPlayers,
  activePlayers: Capacities.activePlayers,
  reservedSlots: Capacities.reservedSlots,
  capacity: Schema.Literal(ROOM_CAPACITY),
  version: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  /** Receipt time at the node, used to reject a frame that predates the room. */
  timestamp: UnixMs,
})
export type RoomTelemetry = typeof RoomTelemetry.Type

/** Node → manager events. */
export const NodeEvent = Schema.Union([
  Schema.TaggedStruct('node.ready', {
    roomId: wireRoomId,
    ...OccupancyFacts.fields,
    timestamp: UnixMs,
  }),
  Schema.TaggedStruct('room.created', {
    roomId: wireRoomId,
    udpHost: wireUdpHost,
    udpPort: UdpPort,
    capacity: Schema.Literal(ROOM_CAPACITY),
    players: Schema.Number.check(
      Schema.isInt(),
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThanOrEqualTo(ROOM_CAPACITY),
    ),
    version: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  }),
  Schema.TaggedStruct('room.telemetry', { telemetry: RoomTelemetry }),
  Schema.TaggedStruct('player.join', {
    roomId: wireRoomId,
    player: wirePlayerId,
    sessionId: SessionId,
    lvSeq: LevelSequence,
    levelId: Schema.optional(LevelId),
  }),
  Schema.TaggedStruct('player.leave', {
    roomId: wireRoomId,
    player: wirePlayerId,
    sessionId: Schema.optional(SessionId),
  }),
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
export type NodeEvent = typeof NodeEvent.Type
export type NodeEventTag = NodeEvent['_tag']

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
        lvSeq: LevelSequenceSchema,
      }),
    ).check(Schema.isMaxLength(MAX_MOVE_GROUP))),
  }),
  /** Ask the node to send a full telemetry frame. */
  Schema.TaggedStruct('room.sync', {
    roomId: wireRoomId,
  }),
])
export type ManagerCommand = typeof ManagerCommand.Type
export type ManagerCommandTag = ManagerCommand['_tag']

/**
 * Manager-issued notice that a room id was claimed by two different endpoints.
 * Carried in the command envelope with an implementation-reserved id; the node
 * must never echo it as an ack.
 */
export const RoomIdConflict = Schema.TaggedStruct('room.id_conflict', {
  roomId: wireRoomId,
})

/** Full outbound envelope. */
export const CommandEnvelope = Schema.Struct({
  v: ProtocolVersion,
  id: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(1),
    Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
  ),
  cmd: ManagerCommand,
})

/** Full inbound envelope: what a manager sends to a node. */
export interface CommandEnvelope {
  readonly v: typeof PROTOCOL_VERSION
  readonly id: number
  readonly cmd: ManagerCommand
}

/** Full outbound event envelope. */
export const EventEnvelope = Schema.Struct({
  v: ProtocolVersion,
  event: NodeEvent,
})

/** Node acknowledgement of exactly one command id. */
export const AckEnvelope = Schema.Struct({
  v: ProtocolVersion,
  id: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(1),
    Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
  ),
  code: Schema.Number.check(Schema.isInt()),
  message: Schema.optional(Schema.String.check(Schema.isMaxLength(512))),
  /** Command-specific success payload; validated by the command's own schema. */
  data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
})
export interface AckEnvelope {
  readonly v: typeof PROTOCOL_VERSION
  readonly id: number
  readonly code: number
  readonly message?: string
  readonly data?: Readonly<Record<string, unknown>>
}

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
  version: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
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
  'room.sync',
] as const satisfies readonly ManagerCommandTag[]

export const EVENT_TAGS = [
  'node.ready',
  'room.created',
  'room.telemetry',
  'player.join',
  'player.leave',
  'room.destroyed',
  'node.draining',
  'move.result',
  'move.completed',
  'reservation.expired',
] as const satisfies readonly NodeEventTag[]

export {
  PlayerId,
  RoomId,
  ReservationToken,
  ResultCode,
  UdpEndpoint,
}
