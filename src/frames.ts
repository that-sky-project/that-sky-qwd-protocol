import { Result, Schema } from 'effect'
import { PROTOCOL_VERSION } from './constants.js'
import {
  AckFrame,
  CommandFrame,
  DeltaFrame,
  HelloFrame,
  ManagerCommand,
  ManagerFrame,
  NodeFrame,
  NotifyFrame,
  PingFrame,
  PongFrame,
  RoomNotice,
  SnapshotFrame,
  type OccupancyFacts,
  type PlayerObservation,
  type RoomState,
} from './control-plane.js'

/**
 * Frame constructors and parsers.
 *
 * Both the manager and the room nodes import these helpers instead of writing
 * `{ _tag: ..., v: ... }` literals by hand. A protocol change then lands in one
 * file and both sides follow; neither side can silently drift to a different
 * envelope shape, tag or protocol version.
 */

const nodeFrameDecoder = Schema.decodeUnknownResult(NodeFrame)
const managerFrameDecoder = Schema.decodeUnknownResult(ManagerFrame)
const commandDecoder = Schema.decodeUnknownResult(ManagerCommand)
const noticeDecoder = Schema.decodeUnknownResult(RoomNotice)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseJson = (text: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string } => {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false, message: 'not JSON' }
  }
}

// --- Node → manager frames ------------------------------------------------

export const helloFrame = (input: {
  readonly roomId: string
  readonly udpHost: string
  readonly udpPort: number
  readonly region?: string | undefined
}): HelloFrame =>
  ({
    _tag: 'hello',
    v: PROTOCOL_VERSION,
    roomId: input.roomId,
    udpHost: input.udpHost,
    udpPort: input.udpPort,
    ...(input.region === undefined ? {} : { region: input.region }),
  }) as HelloFrame

export const snapshotFrame = (seq: number, state: RoomState): SnapshotFrame => ({
  _tag: 'snapshot',
  v: PROTOCOL_VERSION,
  seq,
  state,
})

export const deltaFrame = (input: {
  readonly roomId: string
  readonly baseSeq: number
  readonly seq: number
  readonly upsert: ReadonlyArray<PlayerObservation>
  readonly remove: ReadonlyArray<string>
  readonly occupancy: OccupancyFacts
  readonly timestamp: number
}): DeltaFrame =>
  ({
    _tag: 'delta',
    v: PROTOCOL_VERSION,
    roomId: input.roomId,
    baseSeq: input.baseSeq,
    seq: input.seq,
    upsert: input.upsert,
    remove: input.remove,
    occupancy: input.occupancy,
    timestamp: input.timestamp,
  }) as DeltaFrame

export const notifyFrame = (event: RoomNotice): NotifyFrame => ({
  _tag: 'notify',
  v: PROTOCOL_VERSION,
  event,
})

export const ackFrame = (input: {
  readonly id: number
  readonly code: number
  readonly message?: string | undefined
  readonly data?: Readonly<Record<string, unknown>> | undefined
}): AckFrame => ({
  _tag: 'ack',
  v: PROTOCOL_VERSION,
  id: input.id,
  code: input.code,
  ...(input.message === undefined ? {} : { message: input.message }),
  ...(input.data === undefined ? {} : { data: input.data }),
})

export const pongFrame = (input: {
  readonly id: number
  readonly echo: number
  readonly nodeNow: number
}): PongFrame => ({
  _tag: 'pong',
  v: PROTOCOL_VERSION,
  id: input.id,
  echo: input.echo,
  nodeNow: input.nodeNow,
})

// --- Manager → node frames ------------------------------------------------

export const commandFrame = (id: number, op: ManagerCommand): CommandFrame => ({
  _tag: 'command',
  v: PROTOCOL_VERSION,
  id,
  op,
})

export const pingFrame = (input: { readonly id: number; readonly at: number }): PingFrame => ({
  _tag: 'ping',
  v: PROTOCOL_VERSION,
  id: input.id,
  at: input.at,
})

// --- Encoding -------------------------------------------------------------

/** Serialize any protocol frame for the wire. */
export const encodeFrame = (frame: NodeFrame | ManagerFrame): string => JSON.stringify(frame)

// --- Parsing --------------------------------------------------------------

export type Parsed<T> =
  | { readonly ok: true; readonly frame: T }
  | { readonly ok: false; readonly message: string }

/** Parse and validate one node → manager frame. */
export const parseNodeFrame = (text: string): Parsed<NodeFrame> => {
  const json = parseJson(text)
  if (!json.ok) return json
  const decoded = nodeFrameDecoder(json.value)
  return Result.isFailure(decoded)
    ? { ok: false, message: decoded.failure.message }
    : { ok: true, frame: decoded.success }
}

/** Parse and validate one manager → node frame. */
export const parseManagerFrame = (text: string): Parsed<ManagerFrame> => {
  const json = parseJson(text)
  if (!json.ok) return json
  const decoded = managerFrameDecoder(json.value)
  return Result.isFailure(decoded)
    ? { ok: false, message: decoded.failure.message }
    : { ok: true, frame: decoded.success }
}

/** Parse an already-decoded value as a manager command operation. */
export const readManagerCommand = (value: unknown): Parsed<ManagerCommand> => {
  const decoded = commandDecoder(value)
  return Result.isFailure(decoded)
    ? { ok: false, message: decoded.failure.message }
    : { ok: true, frame: decoded.success }
}

/** Parse an already-decoded value as a room notice. */
export const readRoomNotice = (value: unknown): Parsed<RoomNotice> => {
  const decoded = noticeDecoder(value)
  return Result.isFailure(decoded)
    ? { ok: false, message: decoded.failure.message }
    : { ok: true, frame: decoded.success }
}

export { isRecord }
