#ifndef TRAMPED_GAME_MATH_H
#define TRAMPED_GAME_MATH_H

// Synchronous calls on the game's own packed buffers. The caller owns
// storage and supplies element counts, never byte counts. Distances are
// metres, time is seconds and all rotations use radians.
#ifdef __cplusplus
extern "C" {
#endif

typedef struct ArenaPoint { float x, y, z; } ArenaPoint;

// The bed.js encoder writes the 40- or 60-node graph and contact data.
void arenaStep(double* bed, int count);
// Origin XYZ, four result cells, then one row per segment. Each row
// is mass fraction, centroid fraction, radius and two XYZ endpoints.
void arenaMass(double* segments, int count);
// See support.hpp for the two transforms and reusable sole bounds.
void arenaSupport(double* feet, int count);

// Garment and apparatus buffers are authored by packets.js and surface.js.
void arenaMesh(double* data, int count);
void arenaTorso(const double* skin, int skinCount, double* body, int bodyCount);
void arenaNormals(const ArenaPoint* positions, ArenaPoint* normals, const void* indices,
                  int vertices, int indexCount, int indexBytes);
// Repeated updates can share a layout for the same immutable index array.
// A return value of zero selects the ordinary indexed path.
int arenaNormalLayout(const void* indices, int vertices, int indexCount, int indexBytes);
void arenaBoundNormals(const ArenaPoint* positions, ArenaPoint* normals, const void* indices,
                       int vertices, int indexCount, int indexBytes, int layout);
void arenaBounds(const ArenaPoint* positions, int vertices, double* centerAndRadius);

// Separate passes retained by the native reference renderer.
void arenaSkin(double* data, int count);
void arenaSmooth(float* data, int count);

#ifdef __cplusplus
}
#endif
#endif
