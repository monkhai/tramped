#include <cstdio>
#include <cstdlib>
extern "C" void arenaStep(double*,int);
int main(int argc,char**argv){
  double d[6000]; int n=atoi(argv[1]); if(n<840||n>6000)return 2;
  while(fread(d,8,n,stdin)==n){arenaStep(d,n);fwrite(d+47,8,793,stdout);}
}
