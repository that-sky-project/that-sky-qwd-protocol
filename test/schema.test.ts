import { describe, expect, it } from 'vitest'
import { Schema } from 'effect'
import {
  AckEnvelope,
  CommandEnvelope,
  EventEnvelope,
  ManagerCommand,
  NodeEvent,
} from '../src/control-plane.js'

const decodeEvent = Schema.decodeUnknownResult(NodeEvent)
const decodeCommand = Schema.decodeUnknownResult(ManagerCommand)
const decodeAck = Schema.decodeUnknownResult(AckEnvelope)
const decodeEventEnvelope = Schema.decodeUnknownResult(EventEnvelope)
const decodeCommandEnvelope = Schema.decodeUnknownResult(CommandEnvelope)

const isOk = (result: { _tag: string }): boolean => result._tag === 'Success'

describe('node events', () => {
  it('accepts a full telemetry frame', () => {
    const result = decodeEvent({
      _tag: 'room.telemetry',
      telemetry: {
        roomId: 'r1',
        seq: 3,
        kind: 'full',
        players: [],
        physicalPlayers: 0,
        activePlayers: 0,
        reservedSlots: 0,
        capacity: 8,
        version: 3,
        timestamp: Date.now(),
      },
    })
    expect(isOk(result)).toBe(true)
  })

  it('rejects a join without a session identity', () => {
    const result = decodeEvent({ _tag: 'player.join', roomId: 'r1', player: 'p1', lvSeq: 2 })
    expect(isOk(result)).toBe(false)
  })

  it('normalises an advertised hostname', () => {
    const result = decodeEvent({
      _tag: 'room.created',
      roomId: 'r1',
      udpHost: 'Play.Example.COM',
      udpPort: 7777,
      capacity: 8,
      players: 0,
      version: 1,
    })
    expect(isOk(result)).toBe(true)
    if (isOk(result)) {
      expect((result as { success: { udpHost: string } }).success.udpHost).toBe('play.example.com')
    }
  })

  it('refuses any capacity other than eight', () => {
    const result = decodeEvent({
      _tag: 'room.created',
      roomId: 'r1',
      udpHost: '1.2.3.4',
      udpPort: 7777,
      capacity: 12,
      players: 0,
      version: 1,
    })
    expect(isOk(result)).toBe(false)
  })

  it('refuses an unknown event tag', () => {
    expect(isOk(decodeEvent({ _tag: 'room.exploded', roomId: 'r1' }))).toBe(false)
  })

  it('refuses a host carrying a scheme or port', () => {
    expect(
      isOk(
        decodeEvent({
          _tag: 'room.created',
          roomId: 'r1',
          udpHost: 'http://1.2.3.4:7777',
          udpPort: 7777,
          capacity: 8,
          players: 0,
          version: 1,
        }),
      ),
    ).toBe(false)
  })
})

describe('manager commands', () => {
  it('accepts an allocation hold', () => {
    expect(
      isOk(
        decodeCommand({
          _tag: 'room.reserve',
          roomId: 'r1',
          playerId: 'p1',
          expectedVersion: 3,
          ttlMs: 30_000,
        }),
      ),
    ).toBe(true)
  })

  it('accepts a commit carrying expected participants', () => {
    expect(
      isOk(
        decodeCommand({
          _tag: 'move.commit',
          roomId: 'src',
          moveId: 'm1',
          playerIds: ['p1'],
          toRoomId: 'dst',
          udpHost: '1.2.3.4',
          udpPort: 7777,
          reason: 'merge',
          expiresAt: Date.now() + 1000,
          expectedParticipants: [{ playerId: 'p1', sessionId: 's1', levelId: 42, lvSeq: 1 }],
        }),
      ),
    ).toBe(true)
  })

  it('refuses an unknown move reason', () => {
    expect(
      isOk(
        decodeCommand({
          _tag: 'move.commit',
          roomId: 'src',
          moveId: 'm1',
          playerIds: ['p1'],
          toRoomId: 'dst',
          udpHost: '1.2.3.4',
          udpPort: 7777,
          reason: 'nonsense',
          expiresAt: Date.now(),
          expectedParticipants: [],
        }),
      ),
    ).toBe(false)
  })

  it('caps a move group at seven players', () => {
    const ids = ['1', '2', '3', '4', '5', '6', '7', '8']
    expect(
      isOk(
        decodeCommand({
          _tag: 'move.commit',
          roomId: 'src',
          moveId: 'm1',
          playerIds: ids,
          toRoomId: 'dst',
          udpHost: '1.2.3.4',
          udpPort: 7777,
          reason: 'merge',
          expiresAt: Date.now(),
          expectedParticipants: [],
        }),
      ),
    ).toBe(false)
  })
})

describe('envelopes', () => {
  it('accepts a protocol version one event', () => {
    expect(
      isOk(decodeEventEnvelope({ v: 1, event: { _tag: 'room.destroyed', roomId: 'r1' } })),
    ).toBe(true)
  })

  it('refuses an unknown protocol version', () => {
    expect(
      isOk(decodeEventEnvelope({ v: 2, event: { _tag: 'room.destroyed', roomId: 'r1' } })),
    ).toBe(false)
  })

  it('reserves command id zero', () => {
    expect(isOk(decodeCommandEnvelope({ v: 1, id: 0, cmd: { _tag: 'room.sync', roomId: 'r1' } }))).toBe(
      false,
    )
  })

  it('accepts an ack with a failure code', () => {
    expect(isOk(decodeAck({ v: 1, id: 7, code: 4029, message: 'full', data: {} }))).toBe(true)
  })
})

describe('encoding', () => {
  it('round-trips an event through the wire form', () => {
    const encodeEvent = Schema.encodeSync(NodeEvent)
    const wire = encodeEvent({ _tag: 'player.leave', roomId: 'r1', player: 'p1' } as never)
    expect(wire).toMatchObject({ _tag: 'player.leave', roomId: 'r1', player: 'p1' })
  })
})
