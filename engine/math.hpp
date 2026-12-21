#pragma once
// The Wasm build is freestanding. It uses the browser's transcendental
// functions so that game inputs go through the same Math implementation.
#include <stddef.h>
#ifdef __wasm__
#define HOST_MATH(fn) extern "C" __attribute__((import_module("Math"), import_name(#fn))) double fn(double)
HOST_MATH(asin);
HOST_MATH(cos);
HOST_MATH(sin);
HOST_MATH(exp);
HOST_MATH(log1p);
#undef HOST_MATH
// Math.hypot scales inputs before summing. A one-bit difference can
// round a repeated contact onto the other side of a 1e-7 step boundary.
extern "C" __attribute__((import_module("Math"),import_name("hypot"))) double norm3(double,double,double);
extern "C" __attribute__((import_module("Math"),import_name("hypot"))) double norm4(double,double,double,double);
inline double floor(double x){return __builtin_floor(x);}
inline double sqrt(double x){return __builtin_sqrt(x);}
inline float sqrtf(float x){return __builtin_sqrtf(x);}
inline double fabs(double x){return __builtin_fabs(x);}
#else
#include <cmath>
#endif

namespace {
constexpr double pi=3.14159265358979323846;
constexpr double min(double a,double b){return b<a?b:a;}
constexpr double max(double a,double b){return a<b?b:a;}
constexpr double clamp(double x,double low,double high){return min(max(x,low),high);}
}
