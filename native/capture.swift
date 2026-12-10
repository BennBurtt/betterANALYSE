// ibetterANALYSE capture helper: reads every input channel of a Core Audio device (up to 64)
// and writes interleaved float32 frames to stdout, after one JSON header line.
//   capture --list          JSON list of input devices
//   capture --uid <UID>     capture that device (default input device if absent)
// The process stops when stdin closes (the app quit).
import Foundation
import CoreAudio
import AudioToolbox

func addr(_ sel: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
    return AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}

func stringProp(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector) -> String {
    var a = addr(sel)
    var value: Unmanaged<CFString>? = nil
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    let st = withUnsafeMutablePointer(to: &value) { ptr in
        AudioObjectGetPropertyData(id, &a, 0, nil, &size, UnsafeMutableRawPointer(ptr))
    }
    guard st == noErr, let v = value else { return "" }
    return v.takeRetainedValue() as String
}

func allDevices() -> [AudioDeviceID] {
    var a = addr(kAudioHardwarePropertyDevices)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size) == noErr else { return [] }
    let n = Int(size) / MemoryLayout<AudioDeviceID>.size
    var ids = [AudioDeviceID](repeating: 0, count: n)
    let st = ids.withUnsafeMutableBytes { buf in
        AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size, buf.baseAddress!)
    }
    return st == noErr ? ids : []
}

func inputChannels(_ id: AudioDeviceID) -> Int {
    var a = addr(kAudioDevicePropertyStreamConfiguration, kAudioDevicePropertyScopeInput)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(id, &a, 0, nil, &size) == noErr, size > 0 else { return 0 }
    let raw = UnsafeMutableRawPointer.allocate(byteCount: Int(size), alignment: 16)
    defer { raw.deallocate() }
    guard AudioObjectGetPropertyData(id, &a, 0, nil, &size, raw) == noErr else { return 0 }
    let abl = UnsafeMutableAudioBufferListPointer(raw.assumingMemoryBound(to: AudioBufferList.self))
    var n = 0
    for b in abl { n += Int(b.mNumberChannels) }
    return n
}

func nominalRate(_ id: AudioDeviceID) -> Double {
    var a = addr(kAudioDevicePropertyNominalSampleRate)
    var r: Float64 = 0
    var size = UInt32(MemoryLayout<Float64>.size)
    _ = AudioObjectGetPropertyData(id, &a, 0, nil, &size, &r)
    return r
}

func defaultInput() -> AudioDeviceID {
    var a = addr(kAudioHardwarePropertyDefaultInputDevice)
    var id: AudioDeviceID = 0
    var size = UInt32(MemoryLayout<AudioDeviceID>.size)
    _ = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size, &id)
    return id
}

func jsonLine(_ obj: Any) -> String {
    let data = (try? JSONSerialization.data(withJSONObject: obj, options: [])) ?? Data("{}".utf8)
    return (String(data: data, encoding: .utf8) ?? "{}") + "\n"
}

func fail(_ msg: String, _ code: Int32) -> Never {
    FileHandle.standardError.write(Data((msg + "\n").utf8))
    exit(code)
}

let args = CommandLine.arguments

if args.contains("--list") {
    let def = defaultInput()
    var list: [[String: Any]] = []
    for d in allDevices() {
        let ch = inputChannels(d)
        if ch == 0 { continue }
        list.append(["uid": stringProp(d, kAudioDevicePropertyDeviceUID), "name": stringProp(d, kAudioObjectPropertyName),
                     "channels": ch, "rate": nominalRate(d), "default": d == def])
    }
    FileHandle.standardOutput.write(Data(jsonLine(list).utf8))
    exit(0)
}

var device = defaultInput()
if let i = args.firstIndex(of: "--uid"), i + 1 < args.count {
    let uid = args[i + 1]
    if let d = allDevices().first(where: { stringProp($0, kAudioDevicePropertyDeviceUID) == uid }) { device = d }
}
let channels = min(64, inputChannels(device))
if channels == 0 { fail("device has no input channels", 2) }
let rate = nominalRate(device)
if rate <= 0 { fail("device has no valid sample rate", 2) }

// ---- AUHAL input unit
var gUnit: AudioUnit? = nil
var gChannels = channels
let gMaxFrames = 16384
let gBuffer = UnsafeMutableRawPointer.allocate(byteCount: gMaxFrames * 64 * 4, alignment: 16)

// Lock-free single-producer / single-consumer ring (about 2 s of audio). The Core Audio callback runs on a
// real-time thread: it must never wait, so it only copies into the ring; a separate thread writes to stdout.
// If the app stops reading (frozen, busy), whole blocks are dropped instead of blocking the audio thread.
let gRingBytes = max(1 << 20, Int(rate) * 2 * channels * 4 / (channels * 4) * (channels * 4))
let gRing = UnsafeMutablePointer<UInt8>.allocate(capacity: gRingBytes)
let gIdx = UnsafeMutablePointer<Int>.allocate(capacity: 2)   // [0] bytes written (audio thread), [1] bytes read (writer thread)
gIdx[0] = 0; gIdx[1] = 0

let inputCallback: AURenderCallback = { _, flags, timeStamp, _, frames, _ in
    guard let unit = gUnit, Int(frames) <= gMaxFrames else { return noErr }
    let bytes = Int(frames) * gChannels * 4
    var abl = AudioBufferList(mNumberBuffers: 1,
                              mBuffers: AudioBuffer(mNumberChannels: UInt32(gChannels), mDataByteSize: UInt32(bytes), mData: gBuffer))
    let st = AudioUnitRender(unit, flags, timeStamp, 1, frames, &abl)
    if st != noErr { return st }
    let w = gIdx[0]
    OSMemoryBarrier()
    let r = gIdx[1]
    if bytes > gRingBytes - (w - r) { return noErr }          // ring full: drop this block, never wait
    let off = w % gRingBytes, first = min(bytes, gRingBytes - off)
    let src = gBuffer.assumingMemoryBound(to: UInt8.self)
    memcpy(gRing + off, src, first)
    if bytes > first { memcpy(gRing, src + first, bytes - first) }
    OSMemoryBarrier()
    gIdx[0] = w + bytes
    return noErr
}

// writer thread: everything pending in the ring goes to stdout (this one may block, the audio thread never does)
Thread {
    while true {
        let w = gIdx[0]
        OSMemoryBarrier()
        let r = gIdx[1]
        if w == r { usleep(2000); continue }
        let n = w - r, off = r % gRingBytes, first = min(n, gRingBytes - off)
        fwrite(gRing + off, 1, first, stdout)
        if n > first { fwrite(gRing, 1, n - first, stdout) }
        fflush(stdout)
        OSMemoryBarrier()
        gIdx[1] = r + n
    }
}.start()

var desc = AudioComponentDescription(componentType: kAudioUnitType_Output, componentSubType: kAudioUnitSubType_HALOutput,
                                     componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0)
guard let comp = AudioComponentFindNext(nil, &desc) else { fail("no HAL output component", 3) }
var unit: AudioUnit? = nil
if AudioComponentInstanceNew(comp, &unit) != noErr || unit == nil { fail("cannot create audio unit", 3) }
let au = unit!

var one: UInt32 = 1, zero: UInt32 = 0
var st = AudioUnitSetProperty(au, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, 1, &one, UInt32(MemoryLayout<UInt32>.size))
if st != noErr { fail("enable input failed \(st)", 3) }
st = AudioUnitSetProperty(au, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &zero, UInt32(MemoryLayout<UInt32>.size))
if st != noErr { fail("disable output failed \(st)", 3) }
var dev = device
st = AudioUnitSetProperty(au, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &dev, UInt32(MemoryLayout<AudioDeviceID>.size))
if st != noErr { fail("select device failed \(st)", 3) }

var fmt = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatLinearPCM,
                                      mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
                                      mBytesPerPacket: UInt32(4 * channels), mFramesPerPacket: 1, mBytesPerFrame: UInt32(4 * channels),
                                      mChannelsPerFrame: UInt32(channels), mBitsPerChannel: 32, mReserved: 0)
st = AudioUnitSetProperty(au, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 1, &fmt, UInt32(MemoryLayout<AudioStreamBasicDescription>.size))
if st != noErr { fail("stream format failed \(st)", 3) }

var maxFrames = UInt32(gMaxFrames)
_ = AudioUnitSetProperty(au, kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0, &maxFrames, UInt32(MemoryLayout<UInt32>.size))

var cb = AURenderCallbackStruct(inputProc: inputCallback, inputProcRefCon: nil)
st = AudioUnitSetProperty(au, kAudioOutputUnitProperty_SetInputCallback, kAudioUnitScope_Global, 0, &cb, UInt32(MemoryLayout<AURenderCallbackStruct>.size))
if st != noErr { fail("input callback failed \(st)", 3) }

if AudioUnitInitialize(au) != noErr { fail("initialize failed", 3) }
gUnit = au

let header = jsonLine(["rate": rate, "channels": channels, "name": stringProp(device, kAudioObjectPropertyName),
                       "uid": stringProp(device, kAudioDevicePropertyDeviceUID)])
fputs(header, stdout)
fflush(stdout)

if AudioOutputUnitStart(au) != noErr { fail("start failed", 3) }

// stop cleanly (the app shows the reason and reconnects) if the device goes away or its sample rate changes
var aliveAddr = addr(kAudioDevicePropertyDeviceIsAlive)
_ = AudioObjectAddPropertyListenerBlock(device, &aliveAddr, DispatchQueue.main) { _, _ in
    var alive: UInt32 = 1
    var size = UInt32(MemoryLayout<UInt32>.size)
    var a = addr(kAudioDevicePropertyDeviceIsAlive)
    let s2 = AudioObjectGetPropertyData(device, &a, 0, nil, &size, &alive)
    if s2 != noErr || alive == 0 { fail("device disconnected", 4) }
}
var rateAddr = addr(kAudioDevicePropertyNominalSampleRate)
_ = AudioObjectAddPropertyListenerBlock(device, &rateAddr, DispatchQueue.main) { _, _ in
    if nominalRate(device) != rate { fail("sample rate changed", 5) }
}

// quit when the app closes our stdin
DispatchQueue.global().async {
    while getchar() != EOF {}
    exit(0)
}
dispatchMain()
