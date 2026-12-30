#include <compression.h>
#include <algorithm>
#include <cmath>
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

// Match BufferGeometry.computeVertexNormals, including triangle order and
// the rounding of every sum to Float32. The subsequent wardrobe fit uses
// these normals as its displacement directions.
extern "C" int arenaCastNormals(uint8_t *bytes, size_t size, size_t vertices) {
    #pragma clang fp contract(off)
    if (!bytes || !vertices || vertices > size/24 || size%12 || size==24*vertices ||
        reinterpret_cast<uintptr_t>(bytes)%alignof(float)) return 0;
    const auto pos=reinterpret_cast<const float*>(bytes);
    auto norm=reinterpret_cast<float*>(bytes+12*vertices);
    const auto faces=reinterpret_cast<const uint32_t*>(bytes+24*vertices);
    const size_t count=(size-24*vertices)/sizeof(uint32_t);
    std::fill_n(norm,3*vertices,0.f);
    for (size_t i=0;i<count;i+=3) {
        const size_t a=faces[i],b=faces[i+1],c=faces[i+2];
        if (a>=vertices || b>=vertices || c>=vertices) return 0;
        const float *A=pos+3*a,*B=pos+3*b,*C=pos+3*c;
        const double x=double(C[0])-B[0],y=double(C[1])-B[1],z=double(C[2])-B[2];
        const double u=double(A[0])-B[0],v=double(A[1])-B[1],w=double(A[2])-B[2];
        const double nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
        for (auto j:{a,b,c}) {
            norm[3*j]+=nx;
            norm[3*j+1]+=ny;
            norm[3*j+2]+=nz;
        }
    }
    for (size_t i=0;i<3*vertices;i+=3) {
        const double x=norm[i],y=norm[i+1],z=norm[i+2];
        const double length=std::sqrt(x*x+y*y+z*z);
        if (!std::isfinite(length)) return 0;
        if (length==0) continue;
        const double scale=1./length;
        norm[i]=x*scale;
        norm[i+1]=y*scale;
        norm[i+2]=z*scale;
    }
    return 1;
}
