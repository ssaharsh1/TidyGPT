// Turns numbered PNG frames, and a WAV if there is one, into an MP4 that
// YouTube and social sites take as it is:   encode FOLDER FPS OUT.mp4 [SOUND.wav]
import AVFoundation
import ImageIO

func fail(_ why: String) -> Never { FileHandle.standardError.write((why + "\n").data(using: .utf8)!); exit(1) }

let args = CommandLine.arguments
guard args.count >= 4, let fps = Int32(args[2]) else { fail("encode FOLDER FPS OUT.mp4 [SOUND.wav]") }
let frames = try FileManager.default.contentsOfDirectory(atPath: args[1]).filter { $0.hasSuffix(".png") }.sorted().map { args[1] + "/" + $0 }
func picture(_ file: String) -> CGImage {
  guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fail("Can't read \(file)") }
  return image
}
guard let first = frames.first.map(picture) else { fail("No frames in \(args[1])") }
let out = URL(fileURLWithPath: args[3])
try? FileManager.default.removeItem(at: out)

let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: first.width, AVVideoHeightKey: first.height,
  AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 14_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoExpectedSourceFrameRateKey: fps, AVVideoMaxKeyFrameIntervalKey: fps],
])
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: first.width, kCVPixelBufferHeightKey as String: first.height,
])
writer.add(video)

var reader: AVAssetReader?, samples: AVAssetReaderTrackOutput?, audio: AVAssetWriterInput?
if args.count > 4 {
  let sound = AVURLAsset(url: URL(fileURLWithPath: args[4]))
  guard let track = sound.tracks(withMediaType: .audio).first else { fail("No sound in \(args[4])") }
  reader = try AVAssetReader(asset: sound)
  samples = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false])
  reader!.add(samples!)
  audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 256_000])
  writer.add(audio!)
  reader!.startReading()
}
guard writer.startWriting() else { fail("\(writer.error!)") }
writer.startSession(atSourceTime: .zero)

// Frame colours are sRGB, which video players show as BT.709.
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let group = DispatchGroup()
var index = 0
group.enter()
video.requestMediaDataWhenReady(on: DispatchQueue(label: "video")) {
  while video.isReadyForMoreMediaData {
    guard index < frames.count else { video.markAsFinished(); group.leave(); return }
    autoreleasepool {
      var buffer: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
      let image = picture(frames[index])
      CVPixelBufferLockBaseAddress(buffer!, [])
      let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer!), width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer!), space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
      context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
      CVPixelBufferUnlockBaseAddress(buffer!, [])
      if !adaptor.append(buffer!, withPresentationTime: CMTime(value: Int64(index), timescale: fps)) { fail("\(writer.error!)") }
      index += 1
    }
  }
}
if let audio, let samples {
  group.enter()
  audio.requestMediaDataWhenReady(on: DispatchQueue(label: "audio")) {
    while audio.isReadyForMoreMediaData {
      guard let sample = samples.copyNextSampleBuffer() else { audio.markAsFinished(); group.leave(); return }
      if !audio.append(sample) { fail("\(writer.error!)") }
    }
  }
}
group.wait()
writer.endSession(atSourceTime: CMTime(value: Int64(frames.count), timescale: fps))
let finished = DispatchSemaphore(value: 0)
writer.finishWriting { finished.signal() }
finished.wait()
guard writer.status == .completed else { fail("\(writer.error!)") }
print("\(frames.count) frames, \(Double(frames.count) / Double(fps)) seconds")
