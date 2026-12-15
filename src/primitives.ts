import { Schema } from 'effect'
import { ROOM_CAPACITY } from './constants.js'

/**
 * Branded identifiers.
 *
 * A player id, a room id and a node id are all strings, and swapping them is a
 * bug the compiler would otherwise never catch. Branding makes that impossible
 * without costing anything at runtime: the brand exists only in the type.
 */
export const PlayerId = Schema.String.pipe(Schema.brand('PlayerId'))
export type PlayerId = typeof PlayerId.Type

export const RoomId = Schema.String.pipe(Schema.brand('RoomId'))
export type RoomId = typeof RoomId.Type

export const NodeId = Schema.String.pipe(Schema.brand('NodeId'))
export type NodeId = typeof NodeId.Type

/** Opaque reservation identity issued by a node for an allocation or move. */
export const ReservationToken = Schema.String.pipe(Schema.brand('ReservationToken'))
export type ReservationToken = typeof ReservationToken.Type

/** Bounded free-form identifier as it appears on the wire. */
const idText = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128))

/** Node ids are chosen by the operator or derived from a connection; keep them URL-safe. */
export const NODE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/

/** Wire forms: the same brand, constrained to the length the protocol accepts. */
export const wirePlayerId = idText.pipe(Schema.brand('PlayerId'))
export const wireRoomId = idText.pipe(Schema.brand('RoomId'))
export const wireNodeId = Schema.String.check(Schema.isPattern(NODE_ID_PATTERN)).pipe(
  Schema.brand('NodeId'),
)
export const wireReservationToken = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
).pipe(Schema.brand('ReservationToken'))

/**
 * Player connection identity.
 *
 * `sessionId` identifies one connection. A player that reconnects gets a new
 * session, which is what lets both sides reject late observations belonging to
 * the previous connection. Nodes that predate this field fall back to a stable
 * pseudo-session derived from the player id.
 */
export const SessionId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128))
export type SessionId = typeof SessionId.Type

/**
 * Level generation counter.
 *
 * The node increments this whenever a player's level changes. Because it is a
 * single byte on the wire, comparisons must be wrap-aware: `(next - prev + 256)
 * & 255` decides whether an observation is newer. Both sides share this helper
 * so they can never disagree about which of two observations came first.
 */
export const LevelSequence = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(255),
)
export type LevelSequence = typeof LevelSequence.Type

/** Signed u8 distance from `previous` to `next`; negative means `next` is older. */
export const levelSequenceDelta = (previous: number, next: number): number => {
  const forward = (next - previous + 256) & 255
  return forward >= 128 ? forward - 256 : forward
}

/** True when `next` describes the same state or a later generation than `previous`. */
export const isLevelSequenceNewer = (previous: number, next: number): boolean =>
  levelSequenceDelta(previous, next) >= 0

/**
 * Room level id. Zero means "not yet known": a player is between maps or the
 * node has not reported a level yet. Real level ids are positive.
 */
export const LevelId = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(0xffffffff),
)
export type LevelId = typeof LevelId.Type

/** Unix milliseconds. Rejected when negative or not a safe integer. */
export const UnixMs = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
)
export type UnixMs = typeof UnixMs.Type

/** UDP port, always carried separately from the host. */
export const UdpPort = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(65535),
)
export type UdpPort = typeof UdpPort.Type

/**
 * UDP host: an IPv4 literal, an IPv6 literal, or a DNS name.
 *
 * Deliberately *not* a URL or `host:port`: the port travels in its own field so
 * a value can never be ambiguous. Clients only accept IPv4, so a hostname is an
 * advertised form that the manager resolves before answering a client.
 */
export const UdpHost = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(255)).pipe(
  Schema.brand('UdpHost'),
)
export type UdpHost = typeof UdpHost.Type

/** Occupancy reported by a node for one room. Capacity is always ROOM_CAPACITY. */
export const Capacities = {
  /** Total players physically connected, including players mid-move. */
  physicalPlayers: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(ROOM_CAPACITY),
  ),
  /** Players actually admitted to the level; never exceeds physicalPlayers. */
  activePlayers: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(ROOM_CAPACITY),
  ),
  /** Slots promised to allocations and moves that have not arrived yet. */
  reservedSlots: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(ROOM_CAPACITY),
  ),
} as const
