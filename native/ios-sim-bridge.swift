import Foundation
import ObjectiveC
import IOSurface
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import AppKit

// MARK: - Dynamic Private Framework Loader

final class SimFrameworks {
    static let shared = SimFrameworks()

    let coreSimHandle: UnsafeMutableRawPointer
    let simKitHandle: UnsafeMutableRawPointer

    typealias MouseNSEventFn = @convention(c) (
        UnsafeMutablePointer<CGPoint>,
        UnsafeMutablePointer<CGPoint>?,
        UInt32,
        UInt32,
        UInt32,
        CGSize
    ) -> UnsafeMutableRawPointer?

    typealias KeyboardArbitraryFn = @convention(c) (UInt32, UInt32) -> UnsafeMutableRawPointer?
    typealias ButtonFn = @convention(c) (UInt32, UInt32, UInt32) -> UnsafeMutableRawPointer?

    let mouseNSEvent: MouseNSEventFn
    let keyboardArbitrary: KeyboardArbitraryFn
    let buttonEvent: ButtonFn

    private init() {
        let coreSimPath = "/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator"
        let simKitCandidates = [
            "/Applications/Xcode.app/Contents/SharedFrameworks/SimulatorKit.framework/SimulatorKit",
            "/Applications/Xcode.app/Contents/Developer/Library/PrivateFrameworks/SimulatorKit.framework/SimulatorKit",
            "/Library/Developer/PrivateFrameworks/SimulatorKit.framework/SimulatorKit",
        ]

        guard let cs = dlopen(coreSimPath, RTLD_NOW) else {
            fatalError("Failed to load CoreSimulator.framework: \(String(cString: dlerror()))")
        }
        self.coreSimHandle = cs

        var sk: UnsafeMutableRawPointer?
        if let devDir = ProcessInfo.processInfo.environment["DEVELOPER_DIR"] {
            let custom = (devDir as NSString).deletingLastPathComponent + "/SharedFrameworks/SimulatorKit.framework/SimulatorKit"
            sk = dlopen(custom, RTLD_NOW)
        }
        if sk == nil {
            for candidate in simKitCandidates {
                if let handle = dlopen(candidate, RTLD_NOW) {
                    sk = handle
                    break
                }
            }
        }
        guard let simKit = sk else {
            fatalError("Failed to load SimulatorKit.framework")
        }
        self.simKitHandle = simKit

        guard let mouseSym = dlsym(simKit, "IndigoHIDMessageForMouseNSEvent"),
              let kbSym = dlsym(simKit, "IndigoHIDMessageForKeyboardArbitrary"),
              let btnSym = dlsym(simKit, "IndigoHIDMessageForButton") else {
            fatalError("Failed to resolve IndigoHID symbols from SimulatorKit")
        }

        self.mouseNSEvent = unsafeBitCast(mouseSym, to: MouseNSEventFn.self)
        self.keyboardArbitrary = unsafeBitCast(kbSym, to: KeyboardArbitraryFn.self)
        self.buttonEvent = unsafeBitCast(btnSym, to: ButtonFn.self)
    }
}

// MARK: - CoreSimulator Device Access

final class SimDeviceHandle {
    let device: NSObject
    let udid: String
    let name: String
    let hidClient: NSObject
    let displayDescriptor: NSObject?
    let hidQueue = DispatchQueue(label: "com.agy.iossim.hid")

    typealias SendMessageFn = @convention(c) (
        AnyObject,
        Selector,
        UnsafeMutableRawPointer,
        Bool,
        DispatchQueue?,
        (@convention(block) (NSError?) -> Void)?
    ) -> Void

    private let sendMessageFn: SendMessageFn
    private let sendMessageSel = NSSelectorFromString("sendWithMessage:freeWhenDone:completionQueue:completion:")

    init(udid targetUDID: String?) throws {
        _ = SimFrameworks.shared

        guard let ctxClass: AnyClass = NSClassFromString("SimServiceContext") else {
            throw NSError(domain: "SimBridge", code: 1, userInfo: [NSLocalizedDescriptionKey: "SimServiceContext unavailable"])
        }

        let devDir = ProcessInfo.processInfo.environment["DEVELOPER_DIR"]
            ?? "/Applications/Xcode.app/Contents/Developer"
        let sharedSel = NSSelectorFromString("sharedServiceContextForDeveloperDir:error:")
        typealias SharedDirFn = @convention(c) (AnyClass, Selector, NSString, UnsafeMutablePointer<NSError?>?) -> AnyObject?
        guard let sharedMethod = class_getClassMethod(ctxClass, sharedSel) else {
            throw NSError(domain: "SimBridge", code: 2, userInfo: [NSLocalizedDescriptionKey: "sharedServiceContextForDeveloperDir:error: missing"])
        }
        var err: NSError?
        guard let ctx = unsafeBitCast(method_getImplementation(sharedMethod), to: SharedDirFn.self)(ctxClass, sharedSel, devDir as NSString, &err) else {
            throw err ?? NSError(domain: "SimBridge", code: 3, userInfo: [NSLocalizedDescriptionKey: "Failed to get SimServiceContext"])
        }

        let setSel = NSSelectorFromString("defaultDeviceSetWithError:")
        typealias DefaultSetFn = @convention(c) (AnyObject, Selector, UnsafeMutablePointer<NSError?>?) -> AnyObject?
        guard let setMethod = class_getInstanceMethod(object_getClass(ctx), setSel),
              let deviceSet = unsafeBitCast(method_getImplementation(setMethod), to: DefaultSetFn.self)(ctx, setSel, &err) else {
            throw err ?? NSError(domain: "SimBridge", code: 4, userInfo: [NSLocalizedDescriptionKey: "Failed to get default SimDeviceSet"])
        }

        let devices = (deviceSet.value(forKey: "devices") as? [NSObject]) ?? []
        let matched: NSObject?
        if let target = targetUDID, !target.isEmpty, target.lowercased() != "booted" {
            matched = devices.first { dev in
                guard let u = dev.value(forKey: "UDID") as? UUID else { return false }
                return u.uuidString.caseInsensitiveCompare(target) == .orderedSame
            }
        } else {
            matched = devices.first { dev in
                (dev.value(forKey: "state") as? UInt64) == 3
            }
        }

        guard let dev = matched else {
            throw NSError(domain: "SimBridge", code: 5, userInfo: [NSLocalizedDescriptionKey: "Simulator device not found (udid: \(targetUDID ?? "booted"))"])
        }
        let state = (dev.value(forKey: "state") as? UInt64) ?? 0
        guard state == 3 else {
            throw NSError(domain: "SimBridge", code: 6, userInfo: [NSLocalizedDescriptionKey: "Simulator is not booted (state=\(state))"])
        }

        self.device = dev
        self.udid = (dev.value(forKey: "UDID") as? UUID)?.uuidString ?? (targetUDID ?? "")
        self.name = (dev.value(forKey: "name") as? String) ?? "iOS Simulator"

        // Create HID client
        guard let hidClass: AnyClass = NSClassFromString("_TtC12SimulatorKit24SimDeviceLegacyHIDClient")
                ?? NSClassFromString("SimulatorKit.SimDeviceLegacyHIDClient") else {
            throw NSError(domain: "SimBridge", code: 7, userInfo: [NSLocalizedDescriptionKey: "SimDeviceLegacyHIDClient class unavailable"])
        }

        let allocSel = NSSelectorFromString("alloc")
        typealias AllocFn = @convention(c) (AnyClass, Selector) -> AnyObject
        let rawClient = unsafeBitCast(
            method_getImplementation(class_getClassMethod(hidClass, allocSel)!),
            to: AllocFn.self
        )(hidClass, allocSel)

        let initSel = NSSelectorFromString("initWithDevice:error:")
        typealias InitHIDFn = @convention(c) (AnyObject, Selector, AnyObject, UnsafeMutablePointer<NSError?>?) -> AnyObject?
        guard let initMethod = class_getInstanceMethod(hidClass, initSel),
              let clientObj = unsafeBitCast(method_getImplementation(initMethod), to: InitHIDFn.self)(rawClient, initSel, dev, &err) as? NSObject else {
            throw err ?? NSError(domain: "SimBridge", code: 8, userInfo: [NSLocalizedDescriptionKey: "Failed to initialize SimDeviceLegacyHIDClient"])
        }
        self.hidClient = clientObj

        guard let sendMethod = class_getInstanceMethod(object_getClass(clientObj), sendMessageSel) else {
            throw NSError(domain: "SimBridge", code: 9, userInfo: [NSLocalizedDescriptionKey: "sendWithMessage selector missing"])
        }
        self.sendMessageFn = unsafeBitCast(method_getImplementation(sendMethod), to: SendMessageFn.self)

        // Find main display descriptor with active framebufferSurface
        self.displayDescriptor = SimDeviceHandle.findDisplayDescriptor(device: dev)
    }

    static func findDisplayDescriptor(device: NSObject) -> NSObject? {
        guard let io = device.value(forKey: "io") as? NSObject,
              let ports = io.value(forKey: "ioPorts") as? [NSObject] else {
            return nil
        }
        let descSel = NSSelectorFromString("descriptor")
        let fbSel = NSSelectorFromString("framebufferSurface")
        var fallback: NSObject?
        for p in ports {
            guard p.responds(to: descSel),
                  let desc = p.perform(descSel)?.takeUnretainedValue() as? NSObject,
                  desc.responds(to: fbSel) else { continue }
            if fallback == nil { fallback = desc }
            if let fb = desc.perform(fbSel)?.takeUnretainedValue() {
                let surf = unsafeBitCast(fb, to: IOSurfaceRef.self)
                if IOSurfaceGetWidth(surf) > 0 && IOSurfaceGetHeight(surf) > 0 {
                    return desc
                }
            }
        }
        return fallback
    }

    func currentSurface() -> IOSurfaceRef? {
        let fbSel = NSSelectorFromString("framebufferSurface")
        if let desc = self.displayDescriptor, desc.responds(to: fbSel),
           let fb = desc.perform(fbSel)?.takeUnretainedValue() {
            let surf = unsafeBitCast(fb, to: IOSurfaceRef.self)
            if IOSurfaceGetWidth(surf) > 0 && IOSurfaceGetHeight(surf) > 0 {
                return surf
            }
        }
        if let fresh = SimDeviceHandle.findDisplayDescriptor(device: self.device),
           fresh.responds(to: fbSel),
           let fb = fresh.perform(fbSel)?.takeUnretainedValue() {
            let surf = unsafeBitCast(fb, to: IOSurfaceRef.self)
            if IOSurfaceGetWidth(surf) > 0 && IOSurfaceGetHeight(surf) > 0 {
                return surf
            }
        }
        return nil
    }

    func surfaceSize() -> CGSize {
        if let surf = currentSurface() {
            return CGSize(width: IOSurfaceGetWidth(surf), height: IOSurfaceGetHeight(surf))
        }
        return CGSize(width: 1179, height: 2556)
    }

    // MARK: - HID Dispatch

    private func sendHID(_ msg: UnsafeMutableRawPointer?, wait: Bool = false) {
        guard let msg = msg else { return }
        if wait {
            let sem = DispatchSemaphore(value: 0)
            sendMessageFn(hidClient, sendMessageSel, msg, true, hidQueue) { _ in
                sem.signal()
            }
            _ = sem.wait(timeout: .now() + .seconds(2))
        } else {
            sendMessageFn(hidClient, sendMessageSel, msg, true, hidQueue, nil)
        }
    }

    /// Sends a single-finger touch event using normalized coordinates (0...1, top-left origin).
    func sendTouch(phase: String, normX: Double, normY: Double, wait: Bool = false) {
        let nx = max(0.0, min(1.0, normX))
        let ny = max(0.0, min(1.0, normY))
        var pt = CGPoint(x: nx, y: ny)

        let eventType: UInt32
        switch phase {
        case "down": eventType = 1   // NSEventTypeLeftMouseDown
        case "up":   eventType = 2   // NSEventTypeLeftMouseUp
        case "move", "drag": eventType = 6 // NSEventTypeLeftMouseDragged
        default: return
        }

        // Verified on Xcode 27.2 SimulatorKit: target = 0x32 (50), direction = 0 (normal touch),
        // normalized point with unit size CGSize(width: 1, height: 1).
        let msg = SimFrameworks.shared.mouseNSEvent(&pt, nil, 0x32, eventType, 0, CGSize(width: 1, height: 1))
        sendHID(msg, wait: wait)
    }

    func tap(normX: Double, normY: Double, durationMs: Int = 55) {
        sendTouch(phase: "down", normX: normX, normY: normY, wait: true)
        usleep(useconds_t(max(15, durationMs) * 1000))
        sendTouch(phase: "up", normX: normX, normY: normY, wait: true)
    }

    func swipe(x1: Double, y1: Double, x2: Double, y2: Double, durationMs: Int = 280, steps: Int = 18) {
        let n = max(3, min(60, steps))
        let stepUs = useconds_t(max(8, durationMs / n) * 1000)
        sendTouch(phase: "down", normX: x1, normY: y1, wait: true)
        for i in 1..<n {
            usleep(stepUs)
            let t = Double(i) / Double(n)
            // Ease-out quadratic curve for natural iOS inertia
            let e = 1.0 - (1.0 - t) * (1.0 - t)
            let cx = x1 + (x2 - x1) * e
            let cy = y1 + (y2 - y1) * e
            sendTouch(phase: "move", normX: cx, normY: cy, wait: false)
        }
        usleep(stepUs)
        sendTouch(phase: "move", normX: x2, normY: y2, wait: true)
        usleep(12000)
        sendTouch(phase: "up", normX: x2, normY: y2, wait: true)
    }

    func sendKey(usage: UInt32, phase: String, wait: Bool = false) {
        switch phase {
        case "down":
            let m = SimFrameworks.shared.keyboardArbitrary(usage, 1)
            sendHID(m, wait: wait)
        case "up":
            let m = SimFrameworks.shared.keyboardArbitrary(usage, 2)
            sendHID(m, wait: wait)
        default:
            sendHID(SimFrameworks.shared.keyboardArbitrary(usage, 1), wait: true)
            usleep(15000)
            sendHID(SimFrameworks.shared.keyboardArbitrary(usage, 2), wait: true)
        }
    }

    func sendButton(name: String, wait: Bool = true) {
        // IndigoButtonEventSource values
        let source: UInt32
        switch name.lowercased() {
        case "home":        source = 0x00000000
        case "lock", "power", "side": source = 0x00000001
        case "volume_up", "volup":    source = 0x00000002
        case "volume_down", "voldown": source = 0x00000003
        case "ringer", "mute":        source = 0x00000004
        case "siri":        source = 0x00010000
        default:            source = 0x00000000
        }
        let target: UInt32 = 0x32
        let holdUs: useconds_t = (name.lowercased() == "siri") ? 650_000 : 70_000
        sendHID(SimFrameworks.shared.buttonEvent(source, 1, target), wait: wait)
        usleep(holdUs)
        sendHID(SimFrameworks.shared.buttonEvent(source, 2, target), wait: wait)
    }

    func typeText(_ text: String) {
        // Fast HID keystroke for pure ASCII; clipboard paste fallback for Unicode/CJK
        let isPureASCII = text.unicodeScalars.allSatisfy { $0.value >= 0x09 && $0.value <= 0x7E }
        if isPureASCII {
            for ch in text {
                if let (usage, shift) = hidUsage(for: ch) {
                    if shift {
                        sendKey(usage: 0xE1, phase: "down", wait: true)
                        usleep(8000)
                    }
                    sendKey(usage: usage, phase: "press", wait: true)
                    if shift {
                        usleep(8000)
                        sendKey(usage: 0xE1, phase: "up", wait: true)
                    }
                    usleep(12000)
                }
            }
        } else {
            // Copy to simulator pasteboard via simctl pbcopy, then Cmd+V
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/xcrun")
            proc.arguments = ["simctl", "pbcopy", self.udid]
            let pipe = Pipe()
            proc.standardInput = pipe
            try? proc.run()
            if let data = text.data(using: .utf8) {
                pipe.fileHandleForWriting.write(data)
            }
            pipe.fileHandleForWriting.closeFile()
            proc.waitUntilExit()
            usleep(40000)
            // Left Command (0xE3) + V (0x19)
            sendKey(usage: 0xE3, phase: "down", wait: true)
            usleep(20000)
            sendKey(usage: 0x19, phase: "press", wait: true)
            usleep(20000)
            sendKey(usage: 0xE3, phase: "up", wait: true)
        }
    }
}

// MARK: - USB HID Key Table (US Layout)

func hidUsage(for char: Character) -> (UInt32, Bool)? {
    switch char {
    case "a": return (0x04, false); case "A": return (0x04, true)
    case "b": return (0x05, false); case "B": return (0x05, true)
    case "c": return (0x06, false); case "C": return (0x06, true)
    case "d": return (0x07, false); case "D": return (0x07, true)
    case "e": return (0x08, false); case "E": return (0x08, true)
    case "f": return (0x09, false); case "F": return (0x09, true)
    case "g": return (0x0A, false); case "G": return (0x0A, true)
    case "h": return (0x0B, false); case "H": return (0x0B, true)
    case "i": return (0x0C, false); case "I": return (0x0C, true)
    case "j": return (0x0D, false); case "J": return (0x0D, true)
    case "k": return (0x0E, false); case "K": return (0x0E, true)
    case "l": return (0x0F, false); case "L": return (0x0F, true)
    case "m": return (0x10, false); case "M": return (0x10, true)
    case "n": return (0x11, false); case "N": return (0x11, true)
    case "o": return (0x12, false); case "O": return (0x12, true)
    case "p": return (0x13, false); case "P": return (0x13, true)
    case "q": return (0x14, false); case "Q": return (0x14, true)
    case "r": return (0x15, false); case "R": return (0x15, true)
    case "s": return (0x16, false); case "S": return (0x16, true)
    case "t": return (0x17, false); case "T": return (0x17, true)
    case "u": return (0x18, false); case "U": return (0x18, true)
    case "v": return (0x19, false); case "V": return (0x19, true)
    case "w": return (0x1A, false); case "W": return (0x1A, true)
    case "x": return (0x1B, false); case "X": return (0x1B, true)
    case "y": return (0x1C, false); case "Y": return (0x1C, true)
    case "z": return (0x1D, false); case "Z": return (0x1D, true)
    case "1": return (0x1E, false); case "!": return (0x1E, true)
    case "2": return (0x1F, false); case "@": return (0x1F, true)
    case "3": return (0x20, false); case "#": return (0x20, true)
    case "4": return (0x21, false); case "$": return (0x21, true)
    case "5": return (0x22, false); case "%": return (0x22, true)
    case "6": return (0x23, false); case "^": return (0x23, true)
    case "7": return (0x24, false); case "&": return (0x24, true)
    case "8": return (0x25, false); case "*": return (0x25, true)
    case "9": return (0x26, false); case "(": return (0x26, true)
    case "0": return (0x27, false); case ")": return (0x27, true)
    case "\n", "\r": return (0x28, false)
    case "\t": return (0x2B, false)
    case " ": return (0x2C, false)
    case "-": return (0x2D, false); case "_": return (0x2D, true)
    case "=": return (0x2E, false); case "+": return (0x2E, true)
    case "[": return (0x2F, false); case "{": return (0x2F, true)
    case "]": return (0x30, false); case "}": return (0x30, true)
    case "\\": return (0x31, false); case "|": return (0x31, true)
    case ";": return (0x33, false); case ":": return (0x33, true)
    case "'": return (0x34, false); case "\"": return (0x34, true)
    case "`": return (0x35, false); case "~": return (0x35, true)
    case ",": return (0x36, false); case "<": return (0x36, true)
    case ".": return (0x37, false); case ">": return (0x37, true)
    case "/": return (0x38, false); case "?": return (0x38, true)
    default: return nil
    }
}

// MARK: - Frame Encoding from IOSurface

func encodeSurface(
    _ surface: IOSurfaceRef,
    format: String = "jpeg",
    quality: Double = 0.72,
    maxWidth: Int = 0
) -> (data: Data, width: Int, height: Int)? {
    IOSurfaceLock(surface, .readOnly, nil)
    defer { IOSurfaceUnlock(surface, .readOnly, nil) }

    let width = IOSurfaceGetWidth(surface)
    let height = IOSurfaceGetHeight(surface)
    let bytesPerRow = IOSurfaceGetBytesPerRow(surface)
    let baseAddr = IOSurfaceGetBaseAddress(surface)
    let totalBytes = bytesPerRow * height
    guard width > 0, height > 0, totalBytes > 0 else { return nil }

    let colorSpace = CGColorSpaceCreateDeviceRGB()
    let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue

    guard let rawCtx = CGContext(
        data: baseAddr,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: bytesPerRow,
        space: colorSpace,
        bitmapInfo: bitmapInfo
    ), let fullImage = rawCtx.makeImage() else {
        return nil
    }

    var targetImage = fullImage
    var outW = width
    var outH = height

    if maxWidth > 0 && width > maxWidth {
        outW = maxWidth
        outH = max(1, Int(round(Double(height) * Double(maxWidth) / Double(width))))
        if let scaledCtx = CGContext(
            data: nil,
            width: outW,
            height: outH,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: colorSpace,
            bitmapInfo: bitmapInfo
        ) {
            scaledCtx.interpolationQuality = .medium
            scaledCtx.draw(fullImage, in: CGRect(x: 0, y: 0, width: outW, height: outH))
            if let scaled = scaledCtx.makeImage() {
                targetImage = scaled
            }
        }
    }

    let outData = NSMutableData()
    let uti = (format.lowercased() == "png") ? UTType.png.identifier as CFString : UTType.jpeg.identifier as CFString
    guard let dest = CGImageDestinationCreateWithData(outData, uti, 1, nil) else {
        return nil
    }
    if format.lowercased() == "jpeg" || format.lowercased() == "jpg" {
        let opts: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        CGImageDestinationAddImage(dest, targetImage, opts as CFDictionary)
    } else {
        CGImageDestinationAddImage(dest, targetImage, nil)
    }
    guard CGImageDestinationFinalize(dest) else { return nil }
    return (outData as Data, outW, outH)
}

// MARK: - CLI Argument Parsing

func parseArgs() -> (cmd: String, opts: [String: String]) {
    let args = Array(CommandLine.arguments.dropFirst())
    guard let cmd = args.first else { return ("help", [:]) }
    var opts: [String: String] = [:]
    var i = 1
    while i < args.count {
        let a = args[i]
        if a.hasPrefix("--") {
            let key = String(a.dropFirst(2))
            if i + 1 < args.count && !args[i + 1].hasPrefix("--") {
                opts[key] = args[i + 1]
                i += 2
            } else {
                opts[key] = "true"
                i += 1
            }
        } else {
            i += 1
        }
    }
    return (cmd, opts)
}

func writeFrame(width: UInt32, height: UInt32, jpegData: Data) {
    var header = Data(capacity: 16)
    header.append(contentsOf: [0x53, 0x49, 0x4D, 0x46]) // "SIMF"
    var w = width.bigEndian
    var h = height.bigEndian
    var len = UInt32(jpegData.count).bigEndian
    withUnsafeBytes(of: &w) { header.append(contentsOf: $0) }
    withUnsafeBytes(of: &h) { header.append(contentsOf: $0) }
    withUnsafeBytes(of: &len) { header.append(contentsOf: $0) }
    FileHandle.standardOutput.write(header)
    FileHandle.standardOutput.write(jpegData)
}

func runStream(handle: SimDeviceHandle, opts: [String: String]) {
    var fps = Double(opts["fps"] ?? "30") ?? 30.0
    var quality = Double(opts["quality"] ?? "0.72") ?? 0.72
    var maxWidth = Int(opts["max-width"] ?? "640") ?? 640
    let settingsLock = NSLock()
    var forceFrame = true
    var running = true

    // Listen to stdin JSON lines for live HID control & stream tuning
    let stdinThread = Thread {
        while let line = readLine(strippingNewline: true) {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            guard let data = trimmed.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let cmd = obj["cmd"] as? String else {
                continue
            }
            switch cmd {
            case "touch":
                if let phase = obj["phase"] as? String,
                   let x = obj["x"] as? Double,
                   let y = obj["y"] as? Double {
                    handle.sendTouch(phase: phase, normX: x, normY: y, wait: false)
                }
            case "tap":
                if let x = obj["x"] as? Double, let y = obj["y"] as? Double {
                    let dur = obj["durationMs"] as? Int ?? 55
                    handle.tap(normX: x, normY: y, durationMs: dur)
                }
            case "swipe":
                if let x1 = obj["x1"] as? Double, let y1 = obj["y1"] as? Double,
                   let x2 = obj["x2"] as? Double, let y2 = obj["y2"] as? Double {
                    let dur = obj["durationMs"] as? Int ?? 280
                    let steps = obj["steps"] as? Int ?? 18
                    handle.swipe(x1: x1, y1: y1, x2: x2, y2: y2, durationMs: dur, steps: steps)
                }
            case "key":
                if let usage = obj["usage"] as? Int {
                    let phase = obj["phase"] as? String ?? "press"
                    let modifiers = obj["modifiers"] as? [Int] ?? []
                    if phase == "press" && !modifiers.isEmpty {
                        for mod in modifiers { handle.sendKey(usage: UInt32(mod), phase: "down", wait: true) }
                        usleep(10000)
                        handle.sendKey(usage: UInt32(usage), phase: "press", wait: true)
                        usleep(10000)
                        for mod in modifiers.reversed() { handle.sendKey(usage: UInt32(mod), phase: "up", wait: true) }
                    } else {
                        handle.sendKey(usage: UInt32(usage), phase: phase, wait: false)
                    }
                }
            case "text":
                if let text = obj["text"] as? String {
                    handle.typeText(text)
                }
            case "button":
                if let name = obj["name"] as? String {
                    handle.sendButton(name: name, wait: false)
                }
            case "quality":
                settingsLock.lock()
                if let q = obj["quality"] as? Double { quality = max(0.2, min(0.98, q)) }
                if let mw = obj["maxWidth"] as? Int { maxWidth = max(240, min(2048, mw)) }
                if let f = obj["fps"] as? Double { fps = max(1, min(60, f)) }
                forceFrame = true
                settingsLock.unlock()
            case "refresh":
                settingsLock.lock()
                forceFrame = true
                settingsLock.unlock()
            case "quit":
                running = false
                exit(0)
            default:
                break
            }
        }
        running = false
        exit(0)
    }
    stdinThread.start()

    var lastSeed: UInt32 = 0
    var lastFrameTime: TimeInterval = 0
    var nilSurfaceCount = 0

    // Signal readiness on stderr
    fputs("READY udid=\(handle.udid) name=\(handle.name)\n", stderr)
    fflush(stderr)

    while running {
        autoreleasepool {
            settingsLock.lock()
            let curFps = fps
            let curQuality = quality
            let curMaxWidth = maxWidth
            let mustSend = forceFrame
            forceFrame = false
            settingsLock.unlock()

            let interval = 1.0 / max(1.0, curFps)
            let t0 = Date().timeIntervalSince1970

            if let surf = handle.currentSurface() {
                nilSurfaceCount = 0
                let seed = IOSurfaceGetSeed(surf)
                let heartbeatDue = (t0 - lastFrameTime) >= 1.5
                if mustSend || seed != lastSeed || heartbeatDue {
                    if let encoded = encodeSurface(surf, format: "jpeg", quality: curQuality, maxWidth: curMaxWidth) {
                        writeFrame(width: UInt32(encoded.width), height: UInt32(encoded.height), jpegData: encoded.data)
                        lastSeed = seed
                        lastFrameTime = t0
                    }
                }
            } else {
                nilSurfaceCount += 1
                if nilSurfaceCount > 150 {
                    fputs("ERROR surface_unavailable\n", stderr)
                    fflush(stderr)
                    exit(2)
                }
            }

            let elapsed = Date().timeIntervalSince1970 - t0
            let sleepSec = max(0.004, interval - elapsed)
            usleep(useconds_t(sleepSec * 1_000_000))
        }
    }
}

// MARK: - Entry Point

signal(SIGPIPE, SIG_IGN)
let (cmd, opts) = parseArgs()

do {
    switch cmd {
    case "info":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        let sz = handle.surfaceSize()
        let out: [String: Any] = [
            "udid": handle.udid,
            "name": handle.name,
            "width": Int(sz.width),
            "height": Int(sz.height),
            "hasSurface": handle.currentSurface() != nil,
        ]
        let json = try JSONSerialization.data(withJSONObject: out, options: [])
        print(String(data: json, encoding: .utf8)!)

    case "screenshot":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        let format = opts["format"] ?? "png"
        let quality = Double(opts["quality"] ?? "0.85") ?? 0.85
        let maxWidth = Int(opts["max-width"] ?? "0") ?? 0
        guard let surf = handle.currentSurface(),
              let encoded = encodeSurface(surf, format: format, quality: quality, maxWidth: maxWidth) else {
            throw NSError(domain: "SimBridge", code: 20, userInfo: [NSLocalizedDescriptionKey: "Failed to capture IOSurface"])
        }
        if let outputPath = opts["output"] {
            try encoded.data.write(to: URL(fileURLWithPath: outputPath))
            let info: [String: Any] = ["ok": true, "path": outputPath, "width": encoded.width, "height": encoded.height, "bytes": encoded.data.count]
            let json = try JSONSerialization.data(withJSONObject: info)
            print(String(data: json, encoding: .utf8)!)
        } else {
            FileHandle.standardOutput.write(encoded.data)
        }

    case "tap":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        guard let xVal = Double(opts["x"] ?? ""), let yVal = Double(opts["y"] ?? "") else {
            throw NSError(domain: "SimBridge", code: 21, userInfo: [NSLocalizedDescriptionKey: "Missing --x / --y"])
        }
        let sz = handle.surfaceSize()
        let normalized = (opts["normalized"] == "true") || (xVal <= 1.0 && yVal <= 1.0)
        let nx = normalized ? xVal : xVal / Double(sz.width)
        let ny = normalized ? yVal : yVal / Double(sz.height)
        let dur = Int(opts["duration-ms"] ?? "55") ?? 55
        handle.tap(normX: nx, normY: ny, durationMs: dur)
        print("{\"ok\":true}")

    case "swipe":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        guard let x1 = Double(opts["x1"] ?? ""), let y1 = Double(opts["y1"] ?? ""),
              let x2 = Double(opts["x2"] ?? ""), let y2 = Double(opts["y2"] ?? "") else {
            throw NSError(domain: "SimBridge", code: 22, userInfo: [NSLocalizedDescriptionKey: "Missing --x1/--y1/--x2/--y2"])
        }
        let sz = handle.surfaceSize()
        let normalized = (opts["normalized"] == "true") || (max(x1, y1, x2, y2) <= 1.0)
        let nx1 = normalized ? x1 : x1 / Double(sz.width)
        let ny1 = normalized ? y1 : y1 / Double(sz.height)
        let nx2 = normalized ? x2 : x2 / Double(sz.width)
        let ny2 = normalized ? y2 : y2 / Double(sz.height)
        let dur = Int(opts["duration-ms"] ?? "280") ?? 280
        let steps = Int(opts["steps"] ?? "18") ?? 18
        handle.swipe(x1: nx1, y1: ny1, x2: nx2, y2: ny2, durationMs: dur, steps: steps)
        print("{\"ok\":true}")

    case "text":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        guard let text = opts["text"] else {
            throw NSError(domain: "SimBridge", code: 23, userInfo: [NSLocalizedDescriptionKey: "Missing --text"])
        }
        handle.typeText(text)
        print("{\"ok\":true}")

    case "button":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        let name = opts["name"] ?? "home"
        handle.sendButton(name: name, wait: true)
        print("{\"ok\":true}")

    case "key":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        guard let usage = UInt32(opts["usage"] ?? "") else {
            throw NSError(domain: "SimBridge", code: 24, userInfo: [NSLocalizedDescriptionKey: "Missing --usage"])
        }
        let phase = opts["phase"] ?? "press"
        handle.sendKey(usage: usage, phase: phase, wait: true)
        print("{\"ok\":true}")

    case "stream":
        let handle = try SimDeviceHandle(udid: opts["udid"])
        runStream(handle: handle, opts: opts)

    default:
        let usage = """
        ios-sim-bridge - Native CoreSimulator/SimulatorKit bridge for Antigravity
        Commands:
          info       --udid <UDID|booted>
          screenshot --udid <UDID|booted> [--output path] [--format png|jpeg] [--max-width px]
          tap        --udid <UDID|booted> --x <val> --y <val> [--normalized]
          swipe      --udid <UDID|booted> --x1 <v> --y1 <v> --x2 <v> --y2 <v> [--duration-ms 280]
          text       --udid <UDID|booted> --text "..."
          button     --udid <UDID|booted> --name home|lock|volume_up|volume_down|siri
          key        --udid <UDID|booted> --usage <hid_code> [--phase press|down|up]
          stream     --udid <UDID|booted> [--fps 30] [--quality 0.72] [--max-width 640]
        """
        print(usage)
    }
} catch {
    fputs("ERROR: \(error.localizedDescription)\n", stderr)
    exit(1)
}
