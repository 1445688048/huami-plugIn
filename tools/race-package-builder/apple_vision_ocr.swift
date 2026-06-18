import Foundation
import Vision
import AppKit

struct OCRLine {
    let text: String
    let minX: CGFloat
    let midY: CGFloat
}

func recognize(path: String) throws -> [OCRLine] {
    let url = URL(fileURLWithPath: path)
    guard let image = NSImage(contentsOf: url) else {
        throw NSError(domain: "OCR", code: 1, userInfo: [NSLocalizedDescriptionKey: "Cannot load image"])
    }
    var rect = CGRect(origin: .zero, size: image.size)
    guard let sourceImage = image.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
        throw NSError(domain: "OCR", code: 2, userInfo: [NSLocalizedDescriptionKey: "Cannot create CGImage"])
    }
    guard let cgImage = redrawRGB(sourceImage) else {
        throw NSError(domain: "OCR", code: 3, userInfo: [NSLocalizedDescriptionKey: "Cannot redraw CGImage"])
    }

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    request.minimumTextHeight = 0.008

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    try handler.perform([request])

    let observations = request.results ?? []
    return observations.compactMap { observation in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox
        return OCRLine(text: candidate.string, minX: box.minX, midY: box.midY)
    }
    .sorted { a, b in
        if abs(a.midY - b.midY) > 0.01 { return a.midY > b.midY }
        return a.minX < b.minX
    }
}

func redrawRGB(_ image: CGImage) -> CGImage? {
    let maxWidth = 900
    let width = min(maxWidth, image.width)
    let height = max(1, Int(CGFloat(image.height) * CGFloat(width) / CGFloat(image.width)))
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let context = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: width * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }
    context.setFillColor(NSColor.white.cgColor)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context.makeImage()
}

let paths = CommandLine.arguments.dropFirst()
if paths.isEmpty {
    FileHandle.standardError.write(Data("usage: apple_vision_ocr image...\n".utf8))
    exit(2)
}

for path in paths {
    print("===== \(path) =====")
    do {
        let lines = try recognize(path: path)
        for line in lines {
            print(line.text)
        }
    } catch {
        print("ERROR: \(error)")
    }
}
