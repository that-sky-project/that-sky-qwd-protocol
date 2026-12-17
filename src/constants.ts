/**
 * Fixed, structural constants of the QWD control plane.
 *
 * These are deliberately not configurable. A Sky room holds eight players, the
 * native move executor accepts at most seven companions, and the protocol
 * version is negotiated at handshake time. Making any of them a config knob
 * only lets two deployments disagree about the same cluster.
 */

/** Players a room can host. Fixed by the game, not by this deployment. */
export const ROOM_CAPACITY = 8

/** Largest group a single native Move may carry. */
export const MAX_MOVE_GROUP = 7

/**
 * Lowest sequence number of a manager-issued command. Command ids are strictly
 * positive: zero is reserved so a node can never mistake a command for an ACK.
 */
export const MIN_COMMAND_ID = 1

/**
 * Control-plane version advertised on upgrade and in every frame.
 *
 * Version 2 is a clean break from the event/telemetry protocol:
 *
 *   - the node replicates one authoritative room mirror through sequenced
 *     `snapshot` / `delta` frames, and the manager resynchronises on any gap;
 *   - notifications that are hints rather than state (`move.result`, ...) are
 *     unsequenced and never block the mirror;
 *   - `ping` / `pong` are first-class frames in both directions.
 */
export const PROTOCOL_VERSION = 2
