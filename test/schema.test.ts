import { describe, expect, it } from 'vitest'
import { Schema } from 'effect'
import {
  AckFrame,
  CommandFrame,
  DeltaFrame,
  HelloFrame,
  ManagerFrame,
  NodeFrame,
  NotifyFrame,
  PingFrame,
  PongFrame,
  SnapshotFrame,
} from '../src/control-plane.js'

const decodeNode = Schema.decodeUnknownResult(NodeFrame)
const decodeManager = Schema.decodeUnknownResult(ManagerFrame)
const decodeAck = Schema.decodeUnknownResult(AckFrame)
const decodeCommand = Schema.decodeUnknownResult(CommandFrame)
const decodePing = Schema.decodeUnknownResult(PingFrame)
const decodeSnapshot = Schema.decodeUnknownResult(SnapshotFrame)
const decodeDelta = Schema.decodeUnknownResult(DeltaFrame)
const decodeHello = Schema.decodeUnknownResult(HelloFrame)
const decodeNotify = Schema.decodeUnknownResult(NotifyFrame)
const decodePong = Schema.decodeUnknownResult(PongFrame)

const isOk = (result: { _tag: string }): boolean => result._tag === 'Success'

const occupancy = {
  capacity: 8,
  physicalPlayers: 0,
  activePlayers: 0,
  reservedSlots: 0,
  version: 1,
}

describe('node mirror frames', () => {
  it('accepts a hello frame and normalises the advertised host', () => {
    const result = decodeHello({
      _tag: 'hello',
      v: 2,
      roomId: 'r1',
      udpHost: 'Play.Example.COM',
      udpPort: 7777,
    })
    expect(isOk(result)).toBe(true)
    if (isOk(result)) {
      expect((result as { success: { udpHost: string } }).success.udpHost).toBe('play.example.com')
    }
  })

  it('refuses any capacity other than eight', () => {
    const result = decodeSnapshot({
      _tag: 'snapshot',
      v: 2,
      seq: 1,
      state: {
        roomId: 'r1',
        udpHost: '1.2.3.4',
        udpPort: 7777,
        occupancy: { ...occupancy, capacity: 12 },
        players: [],
        timestamp: Date.now(),
      },
    })
    expect(isOk(result)).toBe(false)
  })

  it('accepts a snapshot frame', () => {
    const result = decodeSnapshot({
      _tag: 'snapshot',
      v: 2,
      seq: 3,
      state: {
        roomId: 'r1',
        udpHost: '1.2.3.4',
        udpPort: 7777,
        occupancy,
        players: [],
        timestamp: Date.now(),
      },
    })
    expect(isOk(result)).toBe(true)
  })

  it('accepts a delta frame', () => {
    const result = decodeDelta({
      _tag: 'delta',
      v: 2,
      roomId: 'r1',
      baseSeq: 3,
      seq: 4,
      upsert: [],
      remove: ['p1'],
      occupancy,
      timestamp: Date.now(),
    })
    expect(isOk(result)).toBe(true)
  })

  it('refuses an unknown envelope tag or version', () => {
    expect(isOk(decodeNode({ _tag: 'explosion', v: 2, roomId: 'r1' }))).toBe(false)
    expect(isOk(decodeHello({ _tag: 'hello', v: 1, roomId: 'r1', udpHost: '1.2.3.4', udpPort: 1 }))).toBe(false)
  })

  it('accepts a notify carrying a move result', () => {
    const result = decodeNotify({
      _tag: 'notify',
      v: 2,
      event: {
        _tag: 'move.result',
        roomId: 'r1',
        moveId: 'm1',
        accepted: true,
        movedPlayerIds: ['p1'],
        failedPlayerIds: [],
        phase: 'source_commit',
      },
    })
    expect(isOk(result)).toBe(true)
  })

  it('accepts a pong frame', () => {
    expect(isOk(decodePong({ _tag: 'pong', v: 2, id: 1, echo: 10, nodeNow: 12 }))).toBe(true)
  })
})

describe('manager frames', () => {
  it('accepts an allocation hold', () => {
    expect(
      isOk(
        decodeCommand({
          _tag: 'command',
          v: 2,
          id: 1,
          op: {
            _tag: 'room.reserve',
            roomId: 'r1',
            playerId: 'p1',
            expectedVersion: 3,
            ttlMs: 30_000,
          },
        }),
      ),
    ).toBe(true)
  })

  it('accepts a commit carrying expected participants', () => {
    expect(
      isOk(
        decodeCommand({
          _tag: 'command',
          v: 2,
          id: 2,
          op: {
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
          },
        }),
      ),
    ).toBe(true)
  })

  it('refuses an unknown move reason', () => {
    expect(
      isOk(
        decodeCommand({
          _tag: 'command',
          v: 2,
          id: 2,
          op: {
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
          },
        }),
      ),
    ).toBe(false)
  })

  it('caps a move group at seven players', () => {
    const ids = ['1', '2', '3', '4', '5', '6', '7', '8']
    expect(
      isOk(
        decodeCommand({
          _tag: 'command',
          v: 2,
          id: 2,
          op: {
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
          },
        }),
      ),
    ).toBe(false)
  })

  it('accepts a ping frame', () => {
    expect(isOk(decodePing({ _tag: 'ping', v: 2, id: 4, at: Date.now() }))).toBe(true)
  })

  it('requires an inner operation object for a command', () => {
    expect(isOk(decodeCommand({ _tag: 'command', v: 2, id: 1, cmd: { _tag: 'room.resync' } }))).toBe(false)
  })
})

describe('envelopes', () => {
  it('refuses an unknown protocol version', () => {
    expect(isOk(decodeNode({ _tag: 'hello', v: 1, roomId: 'r1', udpHost: '1.2.3.4', udpPort: 1 }))).toBe(false)
  })

  it('reserves command id zero', () => {
    expect(
      isOk(decodeAck({ _tag: 'ack', v: 2, id: 0, code: 0 })),
    ).toBe(false)
    expect(
      isOk(decodeCommand({ _tag: 'command', v: 2, id: 0, op: { _tag: 'room.resync', roomId: 'r1' } })),
    ).toBe(false)
  })

  it('accepts an ack with a failure code', () => {
    expect(isOk(decodeAck({ _tag: 'ack', v: 2, id: 7, code: 4029, message: 'full', data: {} }))).toBe(true)
  })

  it('routes a frame by its discriminator', () => {
    expect(isOk(decodeNode({ _tag: 'ack', v: 2, id: 1, code: 0 }))).toBe(true)
    expect(isOk(decodeManager({ _tag: 'ping', v: 2, id: 1, at: 1 }))).toBe(true)
    expect(isOk(decodeManager({ _tag: 'ack', v: 2, id: 1, code: 0 }))).toBe(false)
  })
})

describe('frame constructors and parsers', () => {
  it('builds and round-trips each frame kind through the wire', async () => {
    const frames = await import('../src/frames.js')
    const { PROTOCOL_VERSION } = await import('../src/constants.js')
    const { ResultCode } = await import('../src/result-code.js')

    const hello = frames.helloFrame({ roomId: 'r1', udpHost: '1.2.3.4', udpPort: 7777 })
    expect(hello).toMatchObject({ _tag: 'hello', v: PROTOCOL_VERSION, roomId: 'r1' })
    expect(frames.parseNodeFrame(frames.encodeFrame(hello))).toMatchObject({ ok: true })

    const snapshot = frames.snapshotFrame(1, {
      roomId: 'r1' as never,
      udpHost: '1.2.3.4' as never,
      udpPort: 7777,
      occupancy: { capacity: 8, physicalPlayers: 0, activePlayers: 0, reservedSlots: 0, version: 1 },
      players: [],
      timestamp: 1,
    })
    expect(frames.parseNodeFrame(frames.encodeFrame(snapshot))).toMatchObject({ ok: true })

    const delta = frames.deltaFrame({
      roomId: 'r1',
      baseSeq: 1,
      seq: 2,
      upsert: [],
      remove: ['p1'],
      occupancy: { capacity: 8, physicalPlayers: 0, activePlayers: 0, reservedSlots: 0, version: 2 },
      timestamp: 2,
    })
    expect(frames.parseNodeFrame(frames.encodeFrame(delta))).toMatchObject({ ok: true })

    const notify = frames.notifyFrame({ _tag: 'room.destroyed', roomId: 'r1' as never })
    expect(frames.parseNodeFrame(frames.encodeFrame(notify))).toMatchObject({ ok: true })

    const ack = frames.ackFrame({ id: 7, code: ResultCode.OK })
    expect(frames.parseNodeFrame(frames.encodeFrame(ack))).toMatchObject({ ok: true, frame: ack })

    const pong = frames.pongFrame({ id: 3, echo: 100, nodeNow: 101 })
    expect(frames.parseNodeFrame(frames.encodeFrame(pong))).toMatchObject({ ok: true, frame: pong })

    const command = frames.commandFrame(9, {
      _tag: 'room.resync',
      roomId: 'r1' as never,
      reason: 'sequence_gap',
    })
    expect(command).toMatchObject({ _tag: 'command', v: PROTOCOL_VERSION, id: 9 })
    expect(frames.parseManagerFrame(frames.encodeFrame(command))).toMatchObject({ ok: true })

    const ping = frames.pingFrame({ id: 4, at: 500 })
    expect(frames.parseManagerFrame(frames.encodeFrame(ping))).toMatchObject({ ok: true })
  })

  it('reports a concrete reason for malformed input', async () => {
    const frames = await import('../src/frames.js')
    expect(frames.parseNodeFrame('not json')).toMatchObject({ ok: false, message: 'not JSON' })
    expect(frames.parseNodeFrame('{}')).toMatchObject({ ok: false })
    expect(frames.parseManagerFrame('{"_tag":"ack","v":2,"id":1,"code":0}')).toMatchObject({ ok: false })
  })
})
