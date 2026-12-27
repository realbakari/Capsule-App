import ImageIO
import UIKit

/*
 * Makes photos small enough to send. Each is reduced as it's read, never
 * drawn at full size first, and one is done at a time: a message can carry
 * eight, and eight photos from a new camera at once are more memory than iOS
 * lets an app have. Shared with the share sheet, which has far less.
 */
actor PhotoReducer {
    static let shared = PhotoReducer()

    /// Claude refuses a conversation holding many pictures when one of them is larger.
    static let longSide = 2000

    nonisolated struct Photo: Sendable {
        let jpeg: Data
        let preview: UIImage?
    }

    /// Nil when it isn't a picture.
    func reduce(_ data: Data, to side: Int = longSide) -> Photo? {
        CGImageSourceCreateWithData(data as CFData, nil).flatMap { reduce($0, to: side) }
    }

    func reduce(contentsOf url: URL, to side: Int = longSide) -> Photo? {
        CGImageSourceCreateWithURL(url as CFURL, nil).flatMap { reduce($0, to: side) }
    }

    /// A photo just taken, which is in memory already.
    func reduce(_ image: UIImage) -> Photo? {
        autoreleasepool { image.jpegData(compressionQuality: 0.9) }.flatMap { reduce($0) }
    }

    private func reduce(_ source: CGImageSource, to side: Int) -> Photo? {
        autoreleasepool {
            guard let image = Self.thumbnail(source, side), let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.8) else { return nil }
            return Photo(jpeg: jpeg, preview: CGImageSourceCreateWithData(jpeg as CFData, nil).flatMap { Self.thumbnail($0, 240) }.map { UIImage(cgImage: $0) })
        }
    }

    /// Upright, whichever way the phone was held. Never larger than it was.
    private static func thumbnail(_ source: CGImageSource, _ side: Int) -> CGImage? {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                       kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: side] as CFDictionary
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options)
    }
}
