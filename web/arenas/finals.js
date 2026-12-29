// Women's senior individual trampoline. Dimensions of the neck opening
// and the sleeve length are in mm. See README for evidence by final.
// The home kit is an original, independent of the competition collection.
function suit(finalist,team,edge,front,back,width,sleeve=550,point=0,strap=152,stand=0){
  return {finalist,team,edge,front,back,width,sleeve,point,strap,stand}
}

export const women={
  gym:suit(null,null,0x152d51,76,62,93),
  'nanjing-2026':suit('Zhu Xueying','CHN',0x465777,21,13,69,0,.82,164,22),
  'pamplona-2025':suit('Hu Yicheng','CHN',0x445a90,19,10,68,0,.88,165,24),
  'birmingham-2023':suit('Bryony Page','GBR',0xb51b3b,85,63,99),
  'sofia-2022':suit('Hikaru Mori','JPN',0xe7dddd,88,50,85,0,.85),
  'baku-2021':suit('Bryony Page','GBR',0xbf1839,87,65,91,550,.65),
  'tokyo-2019':suit('Hikaru Mori','JPN',0xa71729,95,46,84,547,.86),
  'st-petersburg-2018':suit('Rosie MacLennan','CAN',0x151424,75,56,92,0),
  'sofia-2017':suit('Tatsiana Piatrenia','BLR',0xbf2c3a,56,48,79,0,0,156),
  'odense-2015':suit('Li Dan','CHN',0x261a33,70,55,82,0),
  'daytona-beach-2014':suit('Liu Lingling','CHN',0xf8c836,62,51,80,0),
  'sofia-2013':suit('Rosie MacLennan','CAN',0x514d5c,75,56,94,0),
  'birmingham-2011':suit('He Wenna','CHN',0xfcd533,54,42,80,0,0,161),
  'portimao-2026':suit('Anzhela Bladtseva','AIN2',0x391228,82,89,93),
  'guimaraes-2024':suit('Bryony Page','GBR',0xcf123b,82,63,96),
  'rimini-2022':suit('Bryony Page','GBR',0xaf1838,82,57,90),
  'sochi-2021':suit('Iana Lebedeva','RUS',0x111321,62,48,88,0,0,165),
  'baku-2018':suit('Yana Pavlova','RUS',0x92a7c6,64,55,88),
  'valladolid-2016':suit('Yana Pavlova','RUS',0xf5f4fa,97,61,92,551,.59),
  'guimaraes-2014':suit('Hanna Harchonak','BLR',0xced8e7,68,48,85),
  'st-petersburg-2012':suit('Amanda Parker','GBR',0xe1e6eb,72,54,90,493)
}

export function kitCredit(entry,female){
  const {finalist,team}=female?women[entry.id]:{finalist:entry.winner,team:entry.team}
  return finalist?finalist+' · '+team:'Original leotard'
}
