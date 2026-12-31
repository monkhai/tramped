// Fast path for the same display-only operations as web/film/foot-roll.js
// and tension.js. Evaluate in doubles and round once at each Float32 store.
// Never modify the solver, the source sag, or a rendered height sample.
#include <algorithm>
#include <cmath>
#include <limits>
#pragma clang fp contract(off)

namespace {
// The same weighted dual quaternion as web/cast/palette.js point().
// Inputs already include the pose-dependent shoulder and toe corrections.
double section(double *d,int count){
    if(count<3 || !(d[1]>=1 && d[1]<=65536 && d[2]>=1 && d[2]<=256))return NAN;
    const int n=int(d[1]),bones=int(d[2]);
    if(count!=3+8*bones+15*n)return NAN;
    const double *palette=d+3,*p=palette+8*bones;
    double *result=d+3+8*bones+12*n;
    for(int i=0;i<n;++i,p+=12,result+=3){
        double q[8]{};
        for(int j=0;j<4;++j){
            if(!(p[3+j]>=0 && p[3+j]<bones))return NAN;
            const auto bone=palette+8*int(p[3+j]);
            double weight=p[7+j];
            if(p[3+j]==3 && bones==48){
                const double upper=weight*p[11];
                for(int k=0;k<8;++k)q[k]+=upper*palette[47*8+k];
                weight-=upper;
            }
            for(int k=0;k<8;++k)q[k]+=weight*bone[k];
        }
        const double x=p[0],y=p[1],z=p[2];
        const double a=q[0],b=q[1],c=q[2],s=q[3],g=q[7];
        const double k=2./std::max(1.e-12,a*a+b*b+c*c+s*s);
        const double u=b*z-c*y+q[4],v=c*x-a*z+q[5],w=a*y-b*x+q[6];
        result[0]=x+k*(s*u+b*w-c*v-g*a);
        result[1]=y+k*(s*v+c*u-a*w-g*b);
        result[2]=z+k*(s*w+a*v-b*u-g*c);
    }
    return 1;
}

double height(const float* bed,int nx,int i,int j,double u,double v){
    const auto top=bed+3*(j*(nx+1)+i)+1,bottom=top+3*(nx+1);
    const double L=top[0],R=top[3],A=bottom[0],B=bottom[3];
    return u+v<=1?L+(R-L)*u+(A-L)*v:B+(A-B)*(1-u)+(R-B)*(1-v);
}

double separation(const double* d,const float* bed,const float* sock,int nx,int nz,int count){
    const auto m=d+8;
    const double dx=nx/d[3],dz=nz/d[4];
    double gap=std::numeric_limits<double>::infinity();
    for(int k=0;k<count;++k,sock+=3){
        const double a=sock[0],b=sock[1],c=sock[2];
        const double s=std::clamp((m[0]*a+m[4]*b+m[8]*c+m[12]+d[6])*dx+nx*.5,0.,double(nx));
        const double t=std::clamp((m[2]*a+m[6]*b+m[10]*c+m[14]+d[7])*dz+nz*.5,0.,double(nz));
        if(!std::isfinite(s)||!std::isfinite(t))return NAN;
        const int i=std::min(nx-1,int(s)),j=std::min(nz-1,int(t));
        const double h=height(bed,nx,i,j,s-i,t-j);
        gap=std::min(gap,m[1]*a+m[5]*b+m[9]*c+m[13]-h);
    }
    return gap;
}

// Compact in place. Seat samples are much denser than the shadow
// cross-sections, but only the few below the cloth require a stamp.
double contact(double* d,int nx,int nz,int count){
    const double dx=d[3]/nx,dz=d[4]/nz,limit=d[3]*.5-d[6];
    const auto m=d+8;
    auto p=d+24;
    const float* bed=reinterpret_cast<float*>(p+3*count);
    int hits=0;
    for(int k=0;k<count;++k){
        const double a=p[3*k],b=p[3*k+1],c=p[3*k+2];
        const double x=m[0]*a+m[4]*b+m[8]*c+m[12],z=m[2]*a+m[6]*b+m[10]*c+m[14];
        if(std::abs(x)>limit||std::abs(z)>.39)continue;
        const double s=x/dx+nx*.5,t=z/dz+nz*.5;
        if(!(s>=0&&s<nx&&t>=0&&t<nz))return NAN;
        const int i=int(s),j=int(t);
        const double h=height(bed,nx,i,j,s-i,t-j);
        const double y=m[1]*a+m[5]*b+m[9]*c+m[13];
        const double depth=std::min(.055,h-y+.001);
        if(depth<=0)continue;
        p[3*hits]=s;p[3*hits+1]=t;p[3*hits+2]=depth;
        ++hits;
    }
    return hits;
}

double hem(const float* p,float* draw,int nx,int nz,int rows,double pitch){
    const int row=3*(nx+1);
    const double step=1/pitch;
    std::copy_n(p,(nz+1)*row,draw);
    double peak=0;
    for(int sign:{-1,1}){
        int stride=sign*row;
        int start=(sign<0?rows-1:nz-rows+1)*row+2;
        for(int j=0;j<rows;++j,start+=stride){
            const double t=std::min(1.,(j+.5)/3);
            const double gain=sign*.60*pitch*t*t*(3-2*t);
            for(int k=start;k<start+row;k+=3){
                const double dy=(double(p[k-1])-p[k-stride-1])*step;
                const double s=dy*dy,excess=s*(1+s);
                const double pull=double(p[k-stride])-draw[k-stride]+gain*excess/(1.2+excess);
                draw[k]=p[k]-pull;
                peak=std::max(peak,std::abs(pull));
            }
        }
    }
    return peak;
}

// The footprint and its two axial profiles come from tension.js. Round
// the loose cloth outside the soles without changing the contact surface.
double lift(float* p,const double* d,int nx,int nz,int rows,const double* slope){
    if(nz%2 || rows>nz/2 || !(d[6]>=0 && d[6]<=d[7] && d[7]<=nx && d[8]>0))return NAN;
    const int first=int(d[6]),last=int(d[7]),row=3*(nx+1);
    const double dz=d[4]/nz,reach=d[8],side=d[9],depth=d[10],weight=d[11];
    const double* radius=slope+nx+1;
    for(int j=nz/2-rows;j<=nz/2+rows;++j){
        const double z=(j-nz/2)*dz/reach;
        for(int i=first,k=j*row+3*i+1;i<=last;++i,k+=3){
            const double r=radius[i]+z*z;
            if(r>=1)continue;
            const double u=1.17*std::max(0.,std::abs(double(p[k+1]))-side);
            const double rise=depth*(std::sqrt(slope[i]+u*u+.025*.025)-.025);
            const double room=std::min({rise,rise-depth-p[k],-double(p[k])});
            if(room<=0)continue;
            const double take=room<.008?room*room/.016:room-.004;
            const double t=std::max(0.,(r-.43)/(1.-.43));
            p[k]+=weight*take*(1.-t*t*(3.-2.*t));
        }
    }
    return 1;
}

void normals(const float* p,float* n,int nx,int nz,int rows){
    const int row=3*(nx+1);
    for(int j=0;j<=nz;j++){
        if(j>rows&&j<nz-rows)continue;
        const int front=j<nz?row:0,back=j?row:0;
        for(int i=0,k=j*row;i<=nx;i++,k+=3){
            const int l=i?k-3:k,r=i<nx?k+3:k;
            const double dx=double(p[r])-p[l],dy=double(p[k+front+1])-p[k-back+1],dz=double(p[k+front+2])-p[k-back+2];
            const double x=dy*(double(p[r+2])-p[l+2])-dz*(double(p[r+1])-p[l+1]),y=dz*dx,z=-dy*dx;
            const double inv=1/std::sqrt(x*x+y*y+z*z);
            n[k]=x*inv;n[k+1]=y*inv;n[k+2]=z*inv;
        }
    }
}
}

extern "C" double arenaFit(double* data,int count){
    if(count>0 && data[0]==4)return section(data,count);
    if(count<24 || !(data[1]>=1&&data[1]<=2048&&data[2]>=1&&data[2]<=2048
        &&data[3]>0&&data[4]>0&&data[5]>=0&&data[5]<=100000))return NAN;
    const int nx=int(data[1]),nz=int(data[2]),items=int(data[5]),n=3*(nx+1)*(nz+1);
    if(data[0]==6){
        if(count!=24+3*items+(n+1)/2)return NAN;
        return contact(data,nx,nz,items);
    }
    const int extra=data[0]==1?3*items:n;
    if(count!=24+(n+extra+1)/2)return NAN;
    auto p=reinterpret_cast<float*>(data+24),out=p+n;
    if(data[0]==1&&items>0)return separation(data,p,out,nx,nz,items);
    if(data[0]==5)return lift(p,data,nx,nz,items,data+24+(n+1)/2);
    if(data[0]==2&&items<=nz/2)return hem(p,out,nx,nz,items,data[4]/nz);
    if(data[0]==3&&items<=nz){normals(p,out,nx,nz,items);return 0;}
    return NAN;
}
