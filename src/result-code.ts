/**
 * Control-plane result codes, shared verbatim by the manager and every node.
 *
 * The numeric values are stable wire identifiers. They are grouped by domain so
 * a new code can be added without renumbering: 4xxx means the caller's request
 * was understood and rejected, 5xxx means the environment could not satisfy a
 * valid request. Both sides import this single definition, so the manager and
 * the node can no longer disagree about what `INTERNAL` means.
 */

export const ResultCode = {
  /** Request completed. */
  OK: 0,

  // --- 4xxx: the caller can fix this -----------------------------------
  /** Malformed envelope, unknown field, or a value outside its range. */
  BAD_REQUEST: 4000,
  /** Missing or invalid credentials. */
  UNAUTHORIZED: 4001,
  /** Authenticated but not allowed to perform this operation. */
  FORBIDDEN: 4003,
  /** The referenced room or player does not exist. */
  NOT_FOUND: 4004,
  /** The operation conflicts with current state (duplicate, busy, wrong owner). */
  CONFLICT: 4009,
  /** The payload exceeded the accepted size. */
  PAYLOAD_TOO_LARGE: 4013,
  /** No room currently has capacity for this request. */
  NO_CAPACITY: 4029,
  /** The plan was built against state that has since advanced; replan. */
  STALE_PLAN: 4090,

  // --- 5xxx: the environment failed a valid request --------------------
  /** The target node cannot accept commands right now (down, draining, backpressure). */
  NODE_UNAVAILABLE: 5001,
  /** The node did not acknowledge within the command deadline. */
  NODE_TIMEOUT: 5002,
  /** A message violated the protocol contract rather than merely carrying bad data. */
  PROTOCOL_ERROR: 5003,
  /** A multi-step coordination flow could not reach a consistent outcome. */
  COORDINATION_FAILED: 5004,
  /** An unexpected internal fault. Always accompanied by a manager-side log entry. */
  INTERNAL: 5999,
} as const

export type ResultCodeValue = (typeof ResultCode)[keyof typeof ResultCode]

const CODE_NAMES = new Map<number, string>(
  Object.entries(ResultCode).map(([name, value]) => [value, name]),
)

/** Stable symbolic name for logs and diagnostics; never used on the wire. */
export const resultCodeName = (code: number): string => CODE_NAMES.get(code) ?? `UNKNOWN_${code}`

/** True when the code means "retry may succeed", used to decide candidate fallthrough. */
export const isRetryableCode = (code: number): boolean =>
  code === ResultCode.NODE_UNAVAILABLE ||
  code === ResultCode.NODE_TIMEOUT ||
  code === ResultCode.NO_CAPACITY ||
  code === ResultCode.STALE_PLAN

/**
 * The HTTP status a code maps to when a code surface is exposed over HTTP.
 * Codes outside the table fall back to 400: the request itself was the problem.
 */
export const httpStatusForCode = (code: number): number => {
  switch (code) {
    case ResultCode.OK:
      return 200
    case ResultCode.UNAUTHORIZED:
      return 401
    case ResultCode.FORBIDDEN:
      return 403
    case ResultCode.NOT_FOUND:
      return 404
    case ResultCode.CONFLICT:
      return 409
    case ResultCode.PAYLOAD_TOO_LARGE:
      return 413
    case ResultCode.NODE_UNAVAILABLE:
      return 503
    case ResultCode.NODE_TIMEOUT:
      return 504
    default:
      return 400
  }
}
