// Competition floors are visual presets. None of the apparatus dimensions,
// scoring zones or simulation parameters live here. See README.md for sources.
export const worlds='World Championships'
export const europeans='European Championships'

const nova={track:'#bc3039',skirt:'#a01e32',landing:'#e8e0d4',line:'#a92436',arches:true}
const novaBlue={track:'#85c1e1',skirt:'#164584',landing:'#dfdad4',line:'#8f303e'}
const skakun={track:'#b7393e',skirt:'#204593',landing:'#a4cbea',line:'#154598'}
const spieth={stripe:'#20478c',track:'#c8dbf0',skirt:'#235399',landing:'#c8dbf0',line:'#20478c'}
const acrosport={track:'#337abb',skirt:'#0b5098',landing:'#b3d6e9',line:'#f7fbff'}

export const gym={id:'gym',city:'Training gym',venue:'Maple court'}
export const championships=[
  {
    id:'pamplona-2025',city:'Pamplona',year:2025,country:'Spain',venue:'Navarra Arena',
    series:worlds,edition:38,art:'ribbons',stage:true,
    colors:['#161150','#dd184e','#5999ff'],seats:['#343443','#272734'],floor:'#b8b2ad',
    pad:'#1557b4',mat:'#b4d7f3',runway:'#b2d3eb',track:nova
  },
  {
    id:'birmingham-2023',city:'Birmingham',year:2023,country:'Great Britain',venue:'Utilita Arena',
    series:worlds,edition:37,art:'pixels',stage:true,
    colors:['#081630','#0ebaba','#ff7843'],seats:['#183251','#233b63'],floor:'#2282c6',
    pad:'#1758b0',mat:'#f0ede4',matEdge:'#b5253e',runway:'#a7d4ed',track:{...novaBlue,track:'#387fc4',landing:'#f9c556'}
  },
  {
    id:'sofia-2022',city:'Sofia',year:2022,country:'Bulgaria',venue:'Arena Sofia',
    series:worlds,edition:36,art:'facets',
    colors:['#152259','#9a2757','#3269b4'],seats:['#832d3b','#752432'],floor:'#adafbe',
    pad:'#1e4ca3',mat:'#a5cbed',runway:'#a6cbe8',track:skakun
  },
  {
    id:'baku-2021',city:'Baku',year:2021,country:'Azerbaijan',venue:'National Gymnastics Arena',
    series:worlds,edition:35,art:'orbit',stage:true,
    colors:['#281563','#ff681d','#7e45df'],seats:['#1176a9','#abd6e2','#9e2545','#152438','#749a46'],floor:'#48577a',
    pad:'#2346a1',mat:'#91c3ef',runway:'#a7ceef',track:{...skakun,landing:'#f7c243'}
  },
  {
    id:'tokyo-2019',city:'Tokyo',year:2019,country:'Japan',venue:'Ariake Gymnastics Centre',
    series:worlds,edition:34,art:'sunrise',
    colors:['#125aa6','#dc2547','#fafafb'],seats:['#bb864d','#dfb27f'],floor:'#1b63af',
    pad:'#1649a3',mat:'#c5dcf5',runway:'#c7dbef',track:spieth
  },
  {
    id:'st-petersburg-2018',city:'St. Petersburg',year:2018,country:'Russia',venue:'Sports and Concert Complex',
    series:worlds,edition:33,art:'bridge',stage:true,
    colors:['#174f59','#80c047','#d4eeef'],seats:['#587076','#9d543b'],floor:'#b8c2ca',
    pad:'#1264ac',mat:'#cae5f3',runway:'#418dbb',track:acrosport
  },
  {
    id:'portimao-2026',city:'Portimão',year:2026,country:'Portugal',venue:'Portimão Arena',
    series:europeans,edition:30,art:'brush',
    colors:['#f0b0a7','#c61a31','#006b46'],seats:['#6e7781','#858893'],floor:'#3c3545',
    pad:'#193b91',mat:'#d2e4f2',runway:'#91c1e8',track:novaBlue
  },
  {
    id:'guimaraes-2024',city:'Guimarães',year:2024,country:'Portugal',venue:'Multiusos de Guimarães',
    series:europeans,edition:29,art:'tiles',
    colors:['#111c48','#16b7ad','#3886e0'],seats:['#5a636f','#7c7784'],floor:'#4388ba',
    pad:'#16498e',mat:'#bddbee',runway:'#b4d9ec',track:novaBlue
  },
  {
    id:'rimini-2022',city:'Rimini',year:2022,country:'Italy',venue:'Fiera di Rimini',
    series:europeans,edition:28,art:'wave',stage:true,
    colors:['#51549e','#7acb9a','#cbd54c'],seats:['#625c74','#51416a'],floor:'#aa71b7',
    pad:'#2055a1',mat:'#a9d1ea',runway:'#87bbd5',track:skakun
  },
  {
    id:'sochi-2021',city:'Sochi',year:2021,country:'Russia',venue:'Iceberg Skating Palace',
    series:europeans,edition:27,art:'peaks',stage:true,
    colors:['#2879b3','#e6447d','#90d0e9'],seats:['#dd6538','#b94037','#dcb34e'],floor:'#1767ad',
    pad:'#1450a3',mat:'#b4dcec',runway:'#9ad7f0',track:acrosport
  },
  {
    id:'baku-2018',city:'Baku',year:2018,country:'Azerbaijan',venue:'National Gymnastics Arena',
    series:europeans,edition:26,art:'flame',
    colors:['#123b74','#12afc5','#5592ea'],seats:['#1176a9','#abd6e2','#9e2545','#152438','#749a46'],floor:'#788fa8',
    pad:'#1f43a1',mat:'#92c2ea',runway:'#99c6ea',track:skakun
  },
  {
    id:'valladolid-2016',city:'Valladolid',year:2016,country:'Spain',venue:'Polideportivo Pisuerga',
    series:europeans,edition:25,art:'stripes',
    colors:['#f2eee7','#b72146','#f8bb31'],seats:['#772553','#742849','#51367c'],floor:'#557ead',
    pad:'#1655a5',mat:'#99c9e3',runway:'#b3d5ed',track:skakun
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
