import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'
import { Schema, SchemaTransformation } from 'effect'
import { UdpHost, UdpPort } from './primitives.js'

/**
 * Host classification. The distinction matters: a client can only be handed an
 * IPv4 address, so an advertised hostname is a *claim* the manager must resolve
 * before answering, while an IPv6 literal can never be answered to a client at
 * all. Treating all three as one opaque string is what previously let a domain
 * reach a field that downstream code assumed was IPv4.
 */
export const UdpHostKind = Schema.Literals(['ipv4', 'ipv6', 'hostname'])
export type UdpHostKind = typeof UdpHostKind.Type

export interface ParsedUdpHost {
  readonly host: string
  readonly kind: UdpHostKind
}

/** Characters that mean the caller passed a URL or `host:port` rather than a host. */
const FORBIDDEN_HOST_CHARS = /[\s/:@?#\\[\]%]/u

/** A bare dotted quad that is not a valid address (`999.1.1.1`, `1.2.3`). */
const LOOKS_NUMERIC = /^[\d.]+$/u

const HOSTNAME_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u

/**
 * Parse and normalise an advertised UDP host.
 *
 * Returns `undefined` for anything that is not an address or a syntactically
 * valid hostname. Normalisation is part of the contract: hosts are lowercased
 * and IDN names are converted to ASCII so that two nodes advertising the same
 * host in different forms compare equal.
 */
export const parseUdpHost = (value: string): ParsedUdpHost | undefined => {
  const trimmed = value.trim()
  const bracketed = trimmed.startsWith('[') && trimmed.endsWith(']')
  const literal = bracketed ? trimmed.slice(1, -1) : trimmed

  const family = isIP(literal)
  if (family === 4) return { host: literal.toLowerCase(), kind: 'ipv4' }
  if (family === 6) return { host: literal.toLowerCase(), kind: 'ipv6' }

  if (literal === '' || FORBIDDEN_HOST_CHARS.test(trimmed) || LOOKS_NUMERIC.test(trimmed)) {
    return undefined
  }

  const ascii = domainToASCII(trimmed).toLowerCase()
  const hostname = ascii.endsWith('.') ? ascii.slice(0, -1) : ascii
  if (hostname === '' || hostname.length > 253) return undefined
  if (!hostname.split('.').every((label) => label.length <= 63 && HOSTNAME_LABEL.test(label))) {
    return undefined
  }
  return { host: ascii, kind: 'hostname' }
}

export const isDomainUdpHost = (host: string): boolean => parseUdpHost(host)?.kind === 'hostname'

export const isIpv4UdpHost = (host: string): boolean => parseUdpHost(host)?.kind === 'ipv4'

/** Reject a value unless it parses as a UDP host. */
const checkParseable = Schema.makeFilter((value: string) =>
  parseUdpHost(value) === undefined
    ? 'expected a UDP host without a URL scheme or port'
    : undefined,
)

/**
 * Host as carried in protocol payloads: validated and normalised, still allowed
 * to be a hostname or an IPv6 literal. This is the form a node advertises.
 */
export const wireUdpHost = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String.check(checkParseable),
    SchemaTransformation.transform({
      decode: (value: string) => parseUdpHost(value)?.host ?? value,
      encode: (value: string) => value,
    }),
  ),
  Schema.brand('UdpHost'),
)

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/u

/** Reject a value unless it is a genuine IPv4 literal, not merely digits and dots. */
const checkIpv4 = Schema.makeFilter((value: string) =>
  parseUdpHost(value)?.kind === 'ipv4' ? undefined : 'expected an IPv4 literal',
)

/**
 * Host usable by a client: an IPv4 literal only.
 *
 * The manager resolves hostnames before replying, so nothing on the client-facing
 * path is allowed to carry a domain. This type is what enforces that.
 */
export const Ipv4Host = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String.check(Schema.isPattern(IPV4_LITERAL), checkIpv4),
    SchemaTransformation.transform({
      decode: (value: string) => parseUdpHost(value)?.host ?? value,
      encode: (value: string) => value,
    }),
  ),
  Schema.brand('Ipv4Host'),
)
export type Ipv4Host = typeof Ipv4Host.Type

/** An advertised endpoint: where a node says clients can reach it. */
export const UdpEndpoint = Schema.Struct({
  udpHost: wireUdpHost,
  udpPort: UdpPort,
})
export type UdpEndpoint = typeof UdpEndpoint.Type

/** A resolved endpoint: guaranteed to be an IPv4 literal. */
export const ResolvedUdpEndpoint = Schema.Struct({
  udpHost: Ipv4Host,
  udpPort: UdpPort,
})
export type ResolvedUdpEndpoint = typeof ResolvedUdpEndpoint.Type

export { UdpHost, UdpPort }
