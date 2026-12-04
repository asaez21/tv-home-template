// Turns a photo into a TV picture: the subject stays sharp and is pushed forward a little, the
// rest is blurred and darkened, and the left and bottom fade into the screen so the clock and
// rows stay easy to read. Uses Apple's on-device subject detection (Vision), nothing is uploaded.
//
//   swift tools/photo_pop.swift photos/in photos/out            (every photo in a folder)
//   swift tools/photo_pop.swift photos/in/beach.jpg photos/out  (one photo)
//   options: --blur 28  --dim 0.55  --sat 0.7  --lift 1.04  --outline 0 (white border, px)
//            --keep 0.6 (keep the people from the top down to this much of their height)
//            --wallpaper (the whole photo fills the screen, for Appearance > Wallpaper)
//            --no-subject (just blur/fade, e.g. landscapes)
//            --full (leave the people where they are; by default they move to the top right,
//                    where the home screen is open, and fade out behind the rows)
//
// Writes, per photo (1920 x 1080): <name>.jpg (the finished picture), and the two layers the TV
// moves at different speeds for depth: <name>.bg.jpg (blurred background) and <name>.subject.png
// (the people/pets cut out, with their shadow, on a see-through background).

import AppKit
import CoreImage
import CoreImage.CIFilterBuiltins
import Vision

let W: CGFloat = 1920, H: CGFloat = 1080
var args = Array(CommandLine.arguments.dropFirst())
func option(_ name: String, _ fallback: Double) -> Double {
    guard let i = args.firstIndex(of: name), i + 1 < args.count, let v = Double(args[i + 1]) else { return fallback }
    args.removeSubrange(i...(i + 1))
    return v
}
let blur = option("--blur", 0), dim = option("--dim", 0.9), lift = option("--lift", 1.04)
let sat = option("--sat", 1), outline = option("--outline", 0)
let keep = option("--keep", 0.63) // this much of the people (from the top) stays above the rows
let noSubject = args.contains("--no-subject")
let corner = !args.contains("--full") // --full: leave the people where they are in the photo
args.removeAll { $0 == "--full" }
// --wallpaper: the whole photo fills the screen (Settings > Appearance > Wallpaper), darkened
// toward the left and bottom so the clock, rows and widgets stay readable; no separate people layer
let wallpaper = args.contains("--wallpaper")
args.removeAll { $0 == "--wallpaper" }
args.removeAll { $0 == "--no-subject" }
guard args.count == 2 else {
    print("usage: swift tools/photo_pop.swift <photo or folder> <out folder> [--blur 28 --dim 0.55 --lift 1.04 --no-subject]")
    exit(1)
}
let input = URL(fileURLWithPath: args[0]), outDir = URL(fileURLWithPath: args[1])
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let ctx = CIContext()

/// Scale and centre `img` so it covers the whole 1920 x 1080 frame.
func cover(_ img: CIImage) -> CIImage {
    let e = img.extent
    let k = max(W / e.width, H / e.height)
    let scaled = img.transformed(by: CGAffineTransform(scaleX: k, y: k))
    let s = scaled.extent
    return scaled.transformed(by: CGAffineTransform(translationX: -s.minX - (s.width - W) / 2, y: -s.minY - (s.height - H) / 2))
}

/// A soft mask of the photo's subject(s) (people, pets, objects), same size as the photo, or nil.
func subjectMask(_ url: URL, size: CGSize) -> CIImage? {
    let req = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(url: url)
    do {
        try handler.perform([req])
        guard let obs = req.results?.first, !obs.allInstances.isEmpty else { return nil }
        let buf = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)
        let m = CIImage(cvPixelBuffer: buf)
        return m.transformed(by: CGAffineTransform(scaleX: size.width / m.extent.width, y: size.height / m.extent.height))
    } catch {
        return nil
    }
}

/// Left-to-right darkening, and the same top-to-bottom fade as the house picture (src/components/
/// house.css): the photo only fills the top of the screen and is gone (black) by 84% of the way down.
func fades() -> CIImage {
    let frame = CGRect(x: 0, y: 0, width: W, height: H)
    let left = CIFilter.linearGradient()
    left.point0 = CGPoint(x: 0, y: 0); left.color0 = CIColor(red: 0, green: 0, blue: 0, alpha: 0.8)
    left.point1 = CGPoint(x: W * 0.42, y: 0); left.color1 = CIColor(red: 0, green: 0, blue: 0, alpha: 0)
    // how much of the photo shows at each height (from the top), as in house.css
    let stops: [(CGFloat, Float)] = [(0, 0.85), (0.22, 1), (0.44, 1), (0.60, 0.55), (0.74, 0.15), (0.84, 0), (1, 0)]
    let rows = Int(H)
    var px = [Float](repeating: 0, count: rows * 4)
    var showPx = [Float](repeating: 0, count: rows * 4)
    for r in 0..<rows { // bitmap row 0 is the top
        let t = CGFloat(r) / H
        var show: Float = 0
        for i in 1..<stops.count where t <= stops[i].0 {
            let (t0, v0) = stops[i - 1], (t1, v1) = stops[i]
            show = v0 + (v1 - v0) * Float((t - t0) / (t1 - t0)); break
        }
        px[r * 4 + 3] = 1 - show // black, premultiplied: colour stays 0
        showPx[r * 4 + 0] = show; showPx[r * 4 + 1] = show; showPx[r * 4 + 2] = show; showPx[r * 4 + 3] = 1
    }
    let data = px.withUnsafeBufferPointer { Data(buffer: $0) }
    let down = CIImage(bitmapData: data, bytesPerRow: 16, size: CGSize(width: 1, height: rows), format: .RGBAf, colorSpace: nil)
        .transformed(by: CGAffineTransform(scaleX: W, y: 1)).cropped(to: frame)
    let showData = showPx.withUnsafeBufferPointer { Data(buffer: $0) }
    houseShow = CIImage(bitmapData: showData, bytesPerRow: 16, size: CGSize(width: 1, height: rows), format: .RGBAf, colorSpace: nil)
        .transformed(by: CGAffineTransform(scaleX: W, y: 1)).cropped(to: frame)
    return left.outputImage!.cropped(to: frame).composited(over: down)
}
/// How much of the picture shows at each height (white = all), the house picture's fade. Set by fades().
var houseShow = CIImage.empty()

/// Where the subject's pixels are (in frame coordinates, y up), from a small copy of its mask.
func bounds(of mask: CIImage) -> CGRect? {
    let w = 192, h = 108
    let small = mask.transformed(by: CGAffineTransform(scaleX: CGFloat(w) / W, y: CGFloat(h) / H))
    var px = [UInt8](repeating: 0, count: w * h * 4)
    ctx.render(small, toBitmap: &px, rowBytes: w * 4, bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .RGBA8, colorSpace: nil)
    var minX = w, minY = h, maxX = -1, maxY = -1
    for y in 0..<h { for x in 0..<w where px[(y * w + x) * 4] > 100 {
        minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
    } }
    guard maxX >= 0 else { return nil }
    // bitmap rows run top-down; CoreImage's y runs bottom-up
    let k = W / CGFloat(w)
    return CGRect(x: CGFloat(minX) * k, y: H - CGFloat(maxY + 1) * k, width: CGFloat(maxX - minX + 1) * k, height: CGFloat(maxY - minY + 1) * k)
}

/// The photo with the subject's spot filled in from the colours around it (so the blurred
/// background has no ghost of the people once they're moved). Done on a small copy: the
/// background is blurred heavily afterwards anyway.
func fillHole(_ photo: CIImage, mask: CIImage) -> CIImage {
    let frame = CGRect(x: 0, y: 0, width: W, height: H)
    // the subject's spot, a little bigger (blurred, then pushed up so the soft edge is all hole)
    let hole = mask.clampedToExtent().applyingGaussianBlur(sigma: 10)
        .applyingFilter("CIColorMatrix", parameters: [
            "inputRVector": CIVector(x: 4, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: 4, z: 0, w: 0),
            "inputBVector": CIVector(x: 0, y: 0, z: 4, w: 0), "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1)])
        .applyingFilter("CIColorClamp").cropped(to: frame)
    let w = 240, h = 135, n = w * h
    let shrink = CGAffineTransform(scaleX: CGFloat(w) / W, y: CGFloat(h) / H)
    var img = [Float](repeating: 0, count: n * 4), m = [Float](repeating: 0, count: n * 4)
    let box = CGRect(x: 0, y: 0, width: w, height: h)
    ctx.render(photo.transformed(by: shrink), toBitmap: &img, rowBytes: w * 16, bounds: box, format: .RGBAf, colorSpace: nil)
    ctx.render(hole.transformed(by: shrink), toBitmap: &m, rowBytes: w * 16, bounds: box, format: .RGBAf, colorSpace: nil)
    // normalised blur: spread the kept colours (weight 1 - hole) into the hole
    var num = [Float](repeating: 0, count: n * 3), den = [Float](repeating: 0, count: n)
    for i in 0..<n {
        let k = 1 - min(1, m[i * 4])
        den[i] = k
        for c in 0..<3 { num[i * 3 + c] = img[i * 4 + c] * k }
    }
    func blur(_ a: inout [Float], _ ch: Int, _ r: Int) {
        var tmp = a
        for _ in 0..<3 {
            for y in 0..<h { for x in 0..<w { for c in 0..<ch { // across
                var s: Float = 0
                for dx in -r...r { s += a[(y * w + min(w - 1, max(0, x + dx))) * ch + c] }
                tmp[(y * w + x) * ch + c] = s / Float(2 * r + 1)
            } } }
            for y in 0..<h { for x in 0..<w { for c in 0..<ch { // down
                var s: Float = 0
                for dy in -r...r { s += tmp[(min(h - 1, max(0, y + dy)) * w + x) * ch + c] }
                a[(y * w + x) * ch + c] = s / Float(2 * r + 1)
            } } }
        }
    }
    blur(&num, 3, 10)
    blur(&den, 1, 10)
    var out = img
    for i in 0..<n where den[i] > 1e-4 {
        for c in 0..<3 { out[i * 4 + c] = num[i * 3 + c] / den[i] }
        out[i * 4 + 3] = 1
    }
    let data = out.withUnsafeBufferPointer { Data(buffer: $0) }
    let spread = CIImage(bitmapData: data, bytesPerRow: w * 16, size: CGSize(width: w, height: h), format: .RGBAf, colorSpace: nil)
        .transformed(by: shrink.inverted()).clampedToExtent().applyingGaussianBlur(sigma: 6).cropped(to: frame)
    return spread.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: photo, kCIInputMaskImageKey: hole]).cropped(to: frame)
}

/// A full-screen wallpaper: the photo covering the screen, a little darker, with a soft shade on
/// the left (behind the clock) and along the bottom (behind the rows and widgets).
func wallpaperPicture(_ photo: CIImage) -> CIImage {
    let frame = CGRect(x: 0, y: 0, width: W, height: H)
    let base = photo.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: log2(dim)]).cropped(to: frame)
    let left = CIFilter.linearGradient()
    left.point0 = CGPoint(x: 0, y: 0); left.color0 = CIColor(red: 0, green: 0, blue: 0, alpha: 0.6)
    left.point1 = CGPoint(x: W * 0.5, y: 0); left.color1 = CIColor(red: 0, green: 0, blue: 0, alpha: 0)
    let bottom = CIFilter.linearGradient()
    bottom.point0 = CGPoint(x: 0, y: 0); bottom.color0 = CIColor(red: 0, green: 0, blue: 0, alpha: 0.75)
    bottom.point1 = CGPoint(x: 0, y: H * 0.62); bottom.color1 = CIColor(red: 0, green: 0, blue: 0, alpha: 0)
    return left.outputImage!.cropped(to: frame)
        .composited(over: bottom.outputImage!.cropped(to: frame))
        .composited(over: base).cropped(to: frame)
}

func process(_ url: URL) {
    guard let src = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
        print("skip (not a picture): \(url.lastPathComponent)"); return
    }
    let photo = cover(src)
    let frame = CGRect(x: 0, y: 0, width: W, height: H)
    if wallpaper {
        let pic = wallpaperPicture(photo)
        let cs = CGColorSpace(name: CGColorSpace.sRGB)!
        let q = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.88]
        let base = outDir.appendingPathComponent(url.deletingPathExtension().lastPathComponent)
        do {
            try ctx.writeJPEGRepresentation(of: pic, to: base.appendingPathExtension("bg.jpg"), colorSpace: cs, options: q)
            print("wallpaper: \(base.path).bg.jpg")
        } catch {
            print("failed: \(url.lastPathComponent): \(error)")
        }
        return
    }
    let mask = noSubject ? nil : subjectMask(url, size: src.extent.size).map { cover($0).applyingGaussianBlur(sigma: 1.2).cropped(to: frame) }
    let box = mask.flatMap(bounds(of:))

    // where the people go: "corner" = the open top-right of the home screen (like the house
    // picture), fading out behind the rows; "full" = where they are in the photo
    var place = CGAffineTransform.identity
    var shownPhoto = photo
    var shownMask = mask
    if let b = box, corner, let m = mask {
        // The whole photo (people and room together) moves and grows so the people fill the open
        // space on the home screen (measured on the TV): heads near the top, right of the clock
        // (x 730), out to x 1700 (the buttons at the top right sit over the room, not over anyone), with the top `keep` of them
        // above "Recommended for you" (y ~500). The rest fades out behind the rows like the house.
        let left: CGFloat = 730, right: CGFloat = 1700, top: CGFloat = 40, rows: CGFloat = 500
        let k = min(1.6, min((right - left) / b.width, (rows - top) / (b.height * CGFloat(keep))))
        let x = right - b.width * k
        place = CGAffineTransform(translationX: x, y: (H - top) - b.height * k).scaledBy(x: k, y: k).translatedBy(x: -b.minX, y: -b.minY)
        // softly fade the photo's own left and right edges into the black, if they're on screen
        let r = frame.applying(place)
        let soft = CIImage(color: .white).cropped(to: r.insetBy(dx: 70, dy: 110)).applyingGaussianBlur(sigma: 40).cropped(to: frame)
        shownPhoto = photo.transformed(by: place).applyingFilter("CIBlendWithMask", parameters: [
            kCIInputBackgroundImageKey: CIImage(color: .black).cropped(to: frame), kCIInputMaskImageKey: soft]).cropped(to: frame)
        shownMask = m.transformed(by: place).cropped(to: frame)
        place = .identity
    } else if box != nil {
        let c = CGPoint(x: frame.midX, y: frame.midY)
        place = CGAffineTransform(translationX: c.x, y: c.y).scaledBy(x: lift, y: lift).translatedBy(x: -c.x, y: -c.y)
    }

    // background: the photo (when blurred, with the people's spot filled in from around it, so
    // there's no blurred copy of them behind), toned with --blur/--dim/--sat, plus
    // the fades that keep the clock and rows readable
    let overlay = fades()
    // (sharp photos keep the people in the background too: the two layers move together)
    var bg = (blur > 0 && shownMask != nil) ? fillHole(shownPhoto, mask: shownMask!) : shownPhoto
    if blur > 0 { bg = bg.clampedToExtent().applyingGaussianBlur(sigma: blur).cropped(to: frame) }
    bg = bg.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: log2(dim)])
        .applyingFilter("CIColorControls", parameters: [kCIInputSaturationKey: sat])
        .cropped(to: frame)
    bg = overlay.composited(over: bg).cropped(to: frame)

    // the people on their own layer, exactly over their spot, with a light shadow
    var layer = CIImage(color: .clear).cropped(to: frame)
    let found = shownMask != nil
    if let m = shownMask {
        let subj = shownPhoto.transformed(by: place)
        let subjMask = m.transformed(by: place).cropped(to: frame)
        let edge = outline > 0
            ? subjMask.applyingFilter("CIMorphologyMaximum", parameters: [kCIInputRadiusKey: outline]).applyingGaussianBlur(sigma: 0.8).cropped(to: frame)
            : subjMask
        let shadowMask = edge.applyingGaussianBlur(sigma: 22).transformed(by: CGAffineTransform(translationX: 0, y: -12)).cropped(to: frame)
        let black = CIImage(color: CIColor(red: 0, green: 0, blue: 0, alpha: 0.45)).cropped(to: frame)
        layer = black.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: layer, kCIInputMaskImageKey: shadowMask])
        if outline > 0 {
            let white = CIImage(color: CIColor(red: 1, green: 1, blue: 1, alpha: 1)).cropped(to: frame)
            layer = white.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: layer, kCIInputMaskImageKey: edge])
        }
        layer = subj.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: layer, kCIInputMaskImageKey: subjMask]).cropped(to: frame)
        // same darkening as the background (so they match), and fading out behind the rows like it
        layer = layer.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: log2(dim)])
        layer = layer.applyingFilter("CIBlendWithMask", parameters: [
            kCIInputBackgroundImageKey: CIImage(color: .clear).cropped(to: frame), kCIInputMaskImageKey: houseShow]).cropped(to: frame)
    }
    let picture = layer.composited(over: bg).cropped(to: frame)

    let out = outDir.appendingPathComponent(url.deletingPathExtension().lastPathComponent + ".jpg")
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    let q = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.85]
    let base = outDir.appendingPathComponent(url.deletingPathExtension().lastPathComponent)
    do {
        try ctx.writeJPEGRepresentation(of: picture, to: out, colorSpace: cs, options: q)
        try ctx.writeJPEGRepresentation(of: bg, to: base.appendingPathExtension("bg.jpg"), colorSpace: cs, options: q)
        if found {
            try ctx.writePNGRepresentation(of: layer, to: base.appendingPathExtension("subject.png"), format: .RGBA8, colorSpace: cs)
        }
        print("\(found ? "subject" : "no subject"): \(out.path)")
    } catch {
        print("failed: \(url.lastPathComponent): \(error)")
    }
}

var isDir: ObjCBool = false
FileManager.default.fileExists(atPath: input.path, isDirectory: &isDir)
let files = isDir.boolValue
    ? (try FileManager.default.contentsOfDirectory(at: input, includingPropertiesForKeys: nil)).filter { !$0.lastPathComponent.hasPrefix(".") }.sorted { $0.path < $1.path }
    : [input]
for f in files { process(f) }
