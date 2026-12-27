#include <compression.h>
#include <cstdint>

// Decode standard Brotli into the caller's buffer. Reject partial input,
// trailing bytes, and a decoded length that disagrees with the manifest.
extern "C" int arenaDecode(uint8_t *bytes, size_t n, const uint8_t *source, size_t length) {
    if (!n || !length) return 0;
    compression_stream stream{};
    if (compression_stream_init(&stream, COMPRESSION_STREAM_DECODE, COMPRESSION_BROTLI) != COMPRESSION_STATUS_OK)
        return false;
    stream.dst_ptr = bytes;
    stream.dst_size = n;
    stream.src_ptr = source;
    stream.src_size = length;
    const auto status = compression_stream_process(&stream, COMPRESSION_STREAM_FINALIZE);
    const bool valid = status == COMPRESSION_STATUS_END && !stream.src_size && !stream.dst_size;
    compression_stream_destroy(&stream);
    return valid;
}
