/**
 * `@that-sky/qwd-protocol` — the single source of truth for the control plane
 * between the QWD room manager and XYSky room nodes.
 *
 * Both processes import these schemas, so they cannot disagree about wire
 * shapes, capacity, sequence rules, or result codes. Anything that both sides
 * must agree on belongs here; anything only one side cares about does not.
 */

export {
  ROOM_CAPACITY,
  MAX_MOVE_GROUP,
  MIN_COMMAND_ID,
  PROTOCOL_VERSION,
} from './constants.js'

export {
  ResultCode,
  type ResultCodeValue,
  resultCodeName,
  isRetryableCode,
  httpStatusForCode,
} from './result-code.js'

export {
  PlayerId,
  RoomId,
  NodeId,
  ReservationToken,
  SessionId,
  LevelId,
  LevelSequence,
  UnixMs,
  UdpPort,
  UdpHost,
  Capacities,
  NODE_ID_PATTERN,
  levelSequenceDelta,
  isLevelSequenceNewer,
  wirePlayerId,
  wireRoomId,
  wireNodeId,
  wireReservationToken,
} from './primitives.js'

export {
  UdpHostKind,
  parseUdpHost,
  isDomainUdpHost,
  isIpv4UdpHost,
  wireUdpHost,
  Ipv4Host,
  UdpEndpoint,
  ResolvedUdpEndpoint,
  type ParsedUdpHost,
} from './udp-endpoint.js'

export {
  ProtocolVersion,
  CommandId,
  SequenceNumber,
  PlayerStatus,
  PlayerObservation,
  OccupancyFacts,
  RoomState,
  HelloFrame,
  SnapshotFrame,
  DeltaFrame,
  RoomNotice,
  type RoomNoticeTag,
  NotifyFrame,
  AckFrame,
  PongFrame,
  NodeFrame,
  type NodeFrameTag,
  ManagerCommand,
  type ManagerCommandTag,
  CommandFrame,
  PingFrame,
  ManagerFrame,
  type ManagerFrameTag,
  ReserveAckData,
  MoveCommitAckData,
  COMMAND_TAGS,
  NOTICE_TAGS,
} from './control-plane.js'

export {
  helloFrame,
  snapshotFrame,
  deltaFrame,
  notifyFrame,
  ackFrame,
  pongFrame,
  commandFrame,
  pingFrame,
  encodeFrame,
  parseNodeFrame,
  parseManagerFrame,
  readManagerCommand,
  readRoomNotice,
  type Parsed,
} from './frames.js'
