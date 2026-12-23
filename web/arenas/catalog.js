// Competition floors are visual presets. None of the apparatus dimensions,
// scoring zones or simulation parameters live here. See README.md for sources.
export const worlds='World Championships'
export const europeans='European Championships'

export const gym={id:'gym',city:'Training gym',venue:'Maple court'}
export const championships=[
  {
    id:'nanjing-2026',city:'Nanjing',year:2026,country:'China',venue:'Yangzi River International Conference Center',
    winner:'Ivan Litvinovich',team:'BLR',
    series:worlds,edition:39,art:'river',stage:true,
    colors:['#072899','#00c8f4','#ff773e'],seats:['#263659','#435887'],floor:'#888ea0',
    pad:'#1178df',mat:'#52b5ff',matEdge:'#186ac8',runway:'#45a2ee'
  },
  {
    id:'pamplona-2025',city:'Pamplona',year:2025,country:'Spain',venue:'Navarra Arena',
    winner:'Wang Zisai',team:'CHN',
    series:worlds,edition:38,art:'ribbons',stage:true,
    colors:['#161150','#dd184e','#5999ff'],seats:['#343443','#272734'],floor:'#b8b2ad',
    pad:'#1557b4',mat:'#b4d7f3',runway:'#b2d3eb'
  },
  {
    id:'birmingham-2023',city:'Birmingham',year:2023,country:'Great Britain',venue:'Utilita Arena',
    winner:'Yan Langyu',team:'CHN',
    series:worlds,edition:37,art:'pixels',stage:true,
    colors:['#081630','#0ebaba','#ff7843'],seats:['#183251','#233b63'],floor:'#2282c6',
    pad:'#1758b0',mat:'#f0ede4',matEdge:'#b5253e',runway:'#a7d4ed'
  },
  {
    id:'sofia-2022',city:'Sofia',year:2022,country:'Bulgaria',venue:'Arena Sofia',
    winner:'Dylan Schmidt',team:'NZL',
    series:worlds,edition:36,art:'facets',
    colors:['#152259','#9a2757','#3269b4'],seats:['#832d3b','#752432'],floor:'#adafbe',
    pad:'#1e4ca3',mat:'#a5cbed',runway:'#a6cbe8'
  },
  {
    id:'baku-2021',city:'Baku',year:2021,country:'Azerbaijan',venue:'National Gymnastics Arena',
    winner:'Yan Langyu',team:'CHN',
    series:worlds,edition:35,art:'orbit',stage:true,
    colors:['#281563','#ff681d','#7e45df'],seats:['#1176a9','#abd6e2','#9e2545','#152438','#749a46'],floor:'#48577a',
    pad:'#2346a1',mat:'#91c3ef',runway:'#a7ceef'
  },
  {
    id:'tokyo-2019',city:'Tokyo',year:2019,country:'Japan',venue:'Ariake Gymnastics Centre',
    winner:'Gao Lei',team:'CHN',
    series:worlds,edition:34,art:'sunrise',
    colors:['#125aa6','#dc2547','#fafafb'],seats:['#bb864d','#dfb27f'],floor:'#1b63af',
    pad:'#1649a3',mat:'#c5dcf5',runway:'#c7dbef'
  },
  {
    id:'st-petersburg-2018',city:'St. Petersburg',year:2018,country:'Russia',venue:'Sports and Concert Complex',
    winner:'Gao Lei',team:'CHN',
    series:worlds,edition:33,art:'bridge',stage:true,
    colors:['#174f59','#80c047','#d4eeef'],seats:['#587076','#9d543b'],floor:'#b8c2ca',
    pad:'#1264ac',mat:'#cae5f3',runway:'#418dbb'
  },
  {
    id:'sofia-2017',city:'Sofia',year:2017,country:'Bulgaria',venue:'Arena Armeec',
    winner:'Gao Lei',team:'CHN',
    series:worlds,edition:32,art:'laurel',stage:true,
    colors:['#112542','#00a57e','#ec334c'],seats:['#7a2934','#842f3a'],floor:'#a2a5ae',
    pad:'#1872bf',mat:'#cbd8e8',matEdge:'#1a407c',runway:'#a3c6e5'
  },
  {
    id:'odense-2015',city:'Odense',year:2015,country:'Denmark',venue:'Stadium Arena Fyn',
    winner:'Gao Lei',team:'CHN',
    series:worlds,edition:31,art:'loops',
    colors:['#12121a','#dd2939','#e8e5d2'],seats:['#4a4246','#70333c'],floor:'#25304c',
    pad:'#155ea8',mat:'#b4cae1',matEdge:'#224279',runway:'#b6cdea'
  },
  {
    id:'daytona-beach-2014',city:'Daytona Beach',year:2014,country:'United States',venue:'Ocean Center',
    winner:'Tu Xiao',team:'CHN',
    series:worlds,edition:30,art:'speedway',
    colors:['#222a3b','#d84339','#f6f3ed'],seats:['#142b46','#243c5a'],floor:'#b3ada2',
    pad:'#1371c6',mat:'#4460a5',matEdge:'#293b7a',runway:'#3478b3'
  },
  {
    id:'sofia-2013',city:'Sofia',year:2013,country:'Bulgaria',venue:'Arena Armeec',
    winner:'Dong Dong',team:'CHN',
    series:worlds,edition:29,art:'mosaic',
    colors:['#e9e3e6','#a3254b','#167395'],seats:['#a63640','#852732'],floor:'#ac343c',
    pad:'#2376bc',mat:'#bcd4e8',matEdge:'#7698ce',runway:'#d2e4ef'
  },
  {
    id:'birmingham-2011',city:'Birmingham',year:2011,country:'Great Britain',venue:'National Indoor Arena',
    winner:'Lu Chunlong',team:'CHN',
    series:worlds,edition:28,art:'cross',stage:true,
    colors:['#102760','#de264e','#faf6ea'],seats:['#8a2330','#942632'],floor:'#314581',
    pad:'#235fbb',mat:'#83b0df',matEdge:'#273c85',runway:'#93badf'
  },
  {
    id:'portimao-2026',city:'Portimão',year:2026,country:'Portugal',venue:'Portimão Arena',
    winner:'Ivan Litvinovich',team:'AIN1',
    series:europeans,edition:30,art:'brush',
    colors:['#f0b0a7','#c61a31','#006b46'],seats:['#6e7781','#858893'],floor:'#3c3545',
    pad:'#193b91',mat:'#d2e4f2',runway:'#91c1e8'
  },
  {
    id:'guimaraes-2024',city:'Guimarães',year:2024,country:'Portugal',venue:'Multiusos de Guimarães',
    winner:'Pedro Ferreira',team:'POR',
    series:europeans,edition:29,art:'tiles',
    colors:['#111c48','#16b7ad','#3886e0'],seats:['#5a636f','#7c7784'],floor:'#4388ba',
    pad:'#16498e',mat:'#bddbee',runway:'#b4d9ec'
  },
  {
    id:'rimini-2022',city:'Rimini',year:2022,country:'Italy',venue:'Fiera di Rimini',
    winner:'Allan Morante',team:'FRA',
    series:europeans,edition:28,art:'wave',stage:true,
    colors:['#51549e','#7acb9a','#cbd54c'],seats:['#625c74','#51416a'],floor:'#aa71b7',
    pad:'#2055a1',mat:'#a9d1ea',runway:'#87bbd5'
  },
  {
    id:'sochi-2021',city:'Sochi',year:2021,country:'Russia',venue:'Iceberg Skating Palace',
    winner:'Aleh Rabtsau',team:'BLR',
    series:europeans,edition:27,art:'peaks',stage:true,
    colors:['#2879b3','#e6447d','#90d0e9'],seats:['#dd6538','#b94037','#dcb34e'],floor:'#1767ad',
    pad:'#1450a3',mat:'#b4dcec',runway:'#9ad7f0'
  },
  {
    id:'baku-2018',city:'Baku',year:2018,country:'Azerbaijan',venue:'National Gymnastics Arena',
    winner:'Diogo Ganchinho',team:'POR',
    series:europeans,edition:26,art:'flame',
    colors:['#123b74','#12afc5','#5592ea'],seats:['#1176a9','#abd6e2','#9e2545','#152438','#749a46'],floor:'#788fa8',
    pad:'#1f43a1',mat:'#92c2ea',runway:'#99c6ea'
  },
  {
    id:'valladolid-2016',city:'Valladolid',year:2016,country:'Spain',venue:'Polideportivo Pisuerga',
    winner:'Uladzislau Hancharou',team:'BLR',
    series:europeans,edition:25,art:'stripes',
    colors:['#f2eee7','#b72146','#f8bb31'],seats:['#772553','#742849','#51367c'],floor:'#557ead',
    pad:'#1655a5',mat:'#99c9e3',runway:'#b3d5ed'
  },
  {
    id:'guimaraes-2014',city:'Guimarães',year:2014,country:'Portugal',venue:'Multiusos de Guimarães',
    winner:'Uladzislau Hancharou',team:'BLR',
    series:europeans,edition:24,art:'castle',
    colors:['#114e40','#b1cf42','#fff4d6'],seats:['#63716f','#828d87'],floor:'#558975',
    pad:'#c3414b',mat:'#c25d64',matEdge:'#8d3044',runway:'#8abba0'
  },
  {
    id:'st-petersburg-2012',city:'St. Petersburg',year:2012,country:'Russia',venue:'Sports and Concert Complex',
    winner:'Dmitry Ushakov',team:'RUS',
    series:europeans,edition:23,art:'spire',stage:true,
    colors:['#134b9c','#ef3543','#9edffb'],seats:['#a66941','#6a759a'],floor:'#5878ad',
    pad:'#1365b1',mat:'#a4cbe4',matEdge:'#2474b8',runway:'#a2cce8'
  }
]

export const arenas=[gym,...championships]
export const arenaById=id=>arenas.find(entry=>entry.id===id)??gym

export function arenaUrl(url,entry){
  const next=new URL(url)
  if(entry===gym)next.searchParams.delete('arena')
  else next.searchParams.set('arena',entry.id)
  return next
}
