// CSS 로 나가는 색 값의 문법. 렌더러(Satori)는 배경 문자열 안의 url() 을 실제로 가져오므로(공개 호스트는 막지 않는다),
// 템플릿·설정의 색과 {{var}} 로 치환된 색은 이 문법에 맞을 때만 CSS 에 들어간다. 함수는 rgb/rgba/hsl/hsla 에 숫자 인자만 허용한다.

const NAMED = new Set(
  (
    'transparent aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood ' +
    'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen ' +
    'darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue ' +
    'darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
    'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory ' +
    'khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen ' +
    'lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime ' +
    'limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
    'olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue ' +
    'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke ' +
    'yellow yellowgreen'
  ).split(' '),
)

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const NUM = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:%|deg|grad|rad|turn)?`
const SEP = String.raw`(?:\s*,\s*|\s+)`
const FUNC = new RegExp(String.raw`^(?:rgba?|hsla?)\(\s*${NUM}${SEP}${NUM}${SEP}${NUM}(?:(?:\s*,\s*|\s*/\s*)${NUM})?\s*\)$`, 'i')

/** #hex(3·4·6·8자리), 숫자 인자만 받는 rgb()/rgba()/hsl()/hsla(), CSS 이름 색, transparent. 앞뒤 공백도 받지 않는다. */
export function isCssColor(value: string): boolean {
  return HEX.test(value) || FUNC.test(value) || NAMED.has(value.toLowerCase())
}

export const COLOR_RULE = '색상은 #hex, rgb()/rgba()/hsl()/hsla()(숫자 인수), CSS 이름 색, transparent만 쓸 수 있습니다'
