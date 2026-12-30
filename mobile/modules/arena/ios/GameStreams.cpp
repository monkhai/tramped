#include <compression.h>
#include <cstdint>
#include <memory>
#include <new>

// The manifest contains the exact decoded byte count. Reject partial input,
// trailing data, and invalid layout flags before exposing a stream to Metal.
extern "C" int arenaDecode(uint8_t *bytes, size_t n, const uint8_t *source, size_t length) {
    if (!n || length < 2) return 0;
    const auto mode = source[0];
    const size_t stride = mode & 127;
    if (mode && (!stride || stride > 32 || n % stride)) return 0;
    std::unique_ptr<uint8_t[]> planes;
    if (stride) {
        planes.reset(new(std::nothrow) uint8_t[n]);
        if (!planes) return 0;
    }
    compression_stream stream{};
    if (compression_stream_init(&stream, COMPRESSION_STREAM_DECODE, COMPRESSION_BROTLI) != COMPRESSION_STATUS_OK)
        return 0;
    stream.dst_ptr = stride ? planes.get() : bytes;
    stream.dst_size = n;
    stream.src_ptr = source + 1;
    stream.src_size = length - 1;
    const auto status = compression_stream_process(&stream, COMPRESSION_STREAM_FINALIZE);
    const bool valid = status == COMPRESSION_STATUS_END && !stream.src_size && !stream.dst_size;
    compression_stream_destroy(&stream);
    if (!valid || !stride) return valid;
    // Restore one channel at a time. Unsigned addition wraps modulo 256.
    const uint8_t *src = planes.get();
    for (size_t lane = 0; lane < stride; ++lane) {
        uint8_t last = 0;
        for (size_t i = lane; i < n; i += stride) {
            bytes[i] = last + *src++;
            if (mode & 128) last = bytes[i];
        }
    }
    return 1;
}
