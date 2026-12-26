// Procedural versions of the maple floor and masonry baked by web/gym.js.
// The packer only selects a surface when the complete reference pixels
// match. Other designs still use the ordinary lossless texture streams.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>
#include <zlib.h>

namespace {
struct Surface {
    uint32_t seed = 4239;
    uint8_t* pixel;
    double random() {
        seed = seed * 1664525u + 1013904223u;
        return double(seed) / 4294967296.;
    }
    void put(double r, double g, double b) {
        auto component = [](double v) {
            return uint8_t(std::clamp(std::nearbyint(v), 0., 255.));
        };
        *pixel++ = component(r);
        *pixel++ = component(g);
        *pixel++ = component(b);
        *pixel++ = 255;
    }
    static double bell(double x) { return std::exp(-x*x); }
    static double smooth(double x, double a, double b) {
        auto t = std::clamp((x-a)/(b-a),0.,1.);
        return t*t*(3.-2.*t);
    }
    void floor() {
        struct Column { double a, foot, soft, shade, window, mats, stands; };
        std::vector<Column> cols(2048);
        for (int i=0; i<2048; ++i) {
            double x = (i/2048.-.5)*30., a = std::abs(x);
            cols[i] = {a, bell((a-1.78)/.106), bell((a-1.78)/.27),
                bell(std::max(0.,std::abs(x-.084)-1.54)/.94),
                (bell((a-4.76)/1.04)+bell((a-8.2)/1.28))*(1+.14*std::sin(11*a)),
                bell(std::max(0.,std::abs(x-4.71)-.77)/.11),
                bell(std::max(0.,std::abs(x+7.53)-2.4)/.24)};
        }
        struct Board { int start; double tone; };
        std::vector<Board> boards;
        boards.reserve(26);
        for (int j=0; j<1536; ++j) {
            double d=(1-j/1536.)*28., z=-15.8+d, b=std::abs(z);
            double foot=bell((b-1.22)/.106),soft=bell((b-1.22)/.28);
            double shade=bell(std::max(0.,std::abs(z-.04)-.72)/.89);
            double mats=bell(std::max(0.,d-1.19)/.117),stands=bell(std::max(0.,d-1.84)/.32);
            double edge=1-.21*bell((d-.173)/.42)-.23*bell((d-.173)/.064);
            double reflection=bell((d-.4)/.68),standReflection=bell((d-1.89)/.77);
            int row=j%9;
            if (!row) {
                boards.clear();
                for (double x=-random()*144; x<2048; x+=97+std::floor(random()*114))
                    boards.push_back({int(std::floor(x)),(random()-.5)*26});
                boards.push_back({2048,0});
            }
            double grain=0, strip=(random()-.5)*6+(row==0?-14:row==1?4:0);
            int index=0;
            for (int i=0; i<2048; ++i) {
                if (i>=boards[index+1].start) ++index;
                const auto& c=cols[i];
                double occlusion=edge*(1-.23*c.shade*shade-.59*c.foot*foot-.17*c.soft*soft-.16*c.foot*(b<1.22))
                    *(1-.61*mats*c.mats-.36*stands*c.stands);
                grain=grain*.92+(random()-.5)*3;
                double t=strip+grain+boards[index].tone+(i==boards[index].start?-17:0)+(random()-.5)*6;
                double r=224+t,g=166+t,k=99+t;
                if (d>1.62&&(std::abs(c.a-3.37)<.026||(std::abs(z+3.75)<.026&&c.a<3.37))) {
                    r=243+t*.6;g=224+t*.6;k=200+t*.6;
                } else if (d>1.62&&std::abs(c.a-2.94)<.022) {
                    r=174+t*.65;g=100+t*.65;k=76+t*.65;
                }
                double gloss=c.window*(.34+random()*.31);
                double blue=reflection+c.mats*mats,wood=c.stands*standReflection;
                put((r+20*gloss-41*blue-14*wood)*occlusion,
                    (g+42*gloss-18*blue-23*wood)*occlusion,(k+66*gloss+16*blue-22*wood)*occlusion);
            }
        }
    }
    void masonry(bool openings) {
        struct Column {double trim, glow, door, corner;};
        std::vector<Column> cols(1536);
        for (int i=0; i<1536; ++i) {
            double x=(i/1536.-.5)*30,a=std::abs(x);
            double edge=std::min(std::abs(a-6.5),std::abs(a-10.48))-2.72/2;
            cols[i]={bell(std::max(0.,edge-.123)/.062),
                bell((a-6.5)/2.7)+.85*bell((a-10.48)/1.6),
                bell(std::max(0.,std::abs(x-6.51)-.89)/.067),
                bell((a-15)/1.9)+.6*bell((a-15)/.38)};
        }
        for (int j=0; j<768; ++j) {
            double y=-1.15+j/768.*12;
            int band=j%14,offset=(j/14%2)*29;
            double row=(random()-.5)*2.5+(band==0?-9:band==1?4:0)
                -14*bell((y-.073)/.165)-17*bell((y-8)/2.2);
            double ledge=32*bell((y-1.64+.12)/.079)+13*bell((y-1.64+.15)/.165)
                +11*smooth(y,1.64-.12,1.64);
            double daylight=19*bell((y-2.06)/3.2),lintel=19*(1-smooth(y,1.04,1.16));
            double block=0,wash=1-smooth(y,.1,3.5);
            for (int i=0; i<1536; ++i) {
                bool joint=(i+offset)%58==0;
                if (joint) block=(random()-.5)*4;
                const auto& c=cols[i];
                double light=openings?daylight*c.glow-ledge*c.trim-lintel*c.door:daylight*.62-9;
                double t=block+row+(random()-.5)*7-(joint?5:0)+light-14*c.corner;
                put(211+t+6*wash,193+t+10*wash,175+t+15*wash);
            }
        }
    }
};

int paintSurface(uint8_t *bytes, int length, int index) {
    Surface paint{4239,bytes};
    if (index==0 && length==2048*1536*4) paint.floor();
    else if ((index==1 || index==2) && length==1536*768*4) paint.masonry(index==1);
    else return 0;
    return 1;
}

// Reverse mobile/streams.mjs after zlib writes into the destination array.
// Keep raw float bits, including signed zero and packed uchar4 attributes.
template<int stride, bool color = false>
void restorePlanes(uint8_t *bytes, int length) {
    uint8_t scratch[16384];
    constexpr int block = sizeof(scratch) / stride * stride;
    length -= length % stride; // An incomplete last record was left verbatim.
    for (int base = 0; base < length; base += block) {
        const int size = length - base < block ? length - base : block;
        std::memcpy(scratch, bytes + base, size);
        const int count = size / stride;
        for (int i = 0; i < count; ++i) {
            auto pixel = bytes + base + i * stride;
            for (int lane = 0; lane < stride; ++lane) pixel[lane] = scratch[lane * count + i];
            if constexpr (stride == 48) {
                // Each material byte is relative to the previous vertex
                // in this block. The first material is stored literally.
                if (i) for (int lane = 0; lane < stride; ++lane) pixel[lane] += pixel[lane-stride];
            } else if (color) {
                pixel[0] += pixel[1];
                pixel[2] += pixel[1];
            }
        }
    }
}

int restoreStream(uint8_t *bytes, int length, int filter) {
    if (length < 0 || length % 4) return 0;
    switch (filter) {
        case 1: {
            restorePlanes<4>(bytes, length);
            uint32_t value = 0;
            for (int i = 0; i < length; i += 4) {
                uint32_t delta;
                std::memcpy(&delta, bytes + i, sizeof(delta));
                value += (delta >> 1) ^ (0u - (delta & 1));
                std::memcpy(bytes + i, &value, sizeof(value));
            }
            break;
        }
        case 4: restorePlanes<4>(bytes, length); break;
        case 8:
            if (length % 8) return 0;
            restorePlanes<8>(bytes, length);
            break;
        case -4: restorePlanes<4, true>(bytes, length); break;
        case 48: restorePlanes<48>(bytes, length); break;
        case 88: restorePlanes<88>(bytes, length); break;
        default: return 0;
    }
    return 1;
}
}

// One checked entry point for the app and the reference stream tests.
extern "C" int arenaDecode(uint8_t *bytes, size_t n, const uint8_t *source, size_t length, int filter) {
    if (!n || n > INT32_MAX || !length) return 0;
    if (filter == -1) return length == 1 && paintSurface(bytes, int(n), source[0]);
    uLongf count = n;
    if (uncompress(bytes, &count, source, length) != Z_OK || count != n) return 0;
    return !filter || restoreStream(bytes, int(n), filter);
}
