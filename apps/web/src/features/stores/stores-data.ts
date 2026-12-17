/**
 * Static PlusFresc shop catalog (T-021, RFC FR-D1).
 * Copied verbatim from the 93 shop records embedded in
 * legacy/BuskPlu_v11.html (script[type="application/json"]#data); the API
 * client arrives in T-106. Coordinates are WGS84 decimal degrees.
 */

export interface StaticStore {
  /** Catalog identifier, 1-2 alphanumeric characters (e.g. "01", "B5"). */
  readonly shopId: string;
  /** Raw shop name as published, including the "Plusfrésc: " prefix. */
  readonly name: string;
  /** Multi-line raw address (street, postal code + city, province). */
  readonly address: string;
  readonly lat: number;
  readonly lng: number;
  readonly hasWifi: boolean;
  readonly phone: string;
  readonly opening: string;
}

export const STORES: readonly StaticStore[] = [
  { shopId: "01", name: "Plusfrésc: PLAÇA LA SAL", address: "PLAÇA LA SAL, 4\n25007 LLEIDA\nLLEIDA ESPAÑA", lat: 41.617016, lng: 0.628293, hasWifi: true, phone: "973241053", opening: "9.00h a 14.30h -17.00 a 21.00h" },
  { shopId: "02", name: "Plusfrésc: PRAT DE LA RIBA", address: "PRAT RIBA, 22\n25004 LLEIDA\nLLEIDA ESPAÑA", lat: 41.619545, lng: 0.620843, hasWifi: true, phone: "973231553", opening: "9.00h-21.00h" },
  { shopId: "03", name: "Plusfrésc: VIA AUGUSTA", address: "VIA AUGUSTA, 188\n08021 BARCELONA\nBarcelona ESPAÑA", lat: 41.3985061, lng: 2.139694, hasWifi: true, phone: "933624093", opening: "9.00h-21.00h" },
  { shopId: "04", name: "Plusfrésc: CAMBRILS", address: "BALEARS, 5\n43850 CAMBRILS\nTarragona España", lat: 41.068289, lng: 1.057587, hasWifi: true, phone: "977362894", opening: "9.00h-21.00h dium 9.00h-14.30h" },
  { shopId: "05", name: "Plusfrésc: TORRES DE SEGRE", address: "PAU CASALS , 2\n\n25170 TORRES DE SEGRE\nLLEIDA ESPAÑA", lat: 41.533648, lng: 0.515072, hasWifi: true, phone: "973792148", opening: "dill-diss 9.00h a 13.30h -16.30h -20.00h" },
  { shopId: "06", name: "Plusfrésc: POBLA CERVOLES", address: "AV.GARRIGUES,S/N\n25471 LA POBLA DE CERVOLES\nLLEIDA ESPAÑA", lat: 41.366207, lng: 0.914479, hasWifi: false, phone: "973176008", opening: "dill i dj 10h a 13h/dm-dx i div 10h a 13.h-16.30h a 19.30h/diss 10h a 13.h-17h a 20h" },
  { shopId: "07", name: "Plusfrésc: TORREGROSSA", address: "RONDA SUD, 2 B\n25141 TORREGROSSA\nLLEIDA ESPAÑA", lat: 41.581086, lng: 0.826994, hasWifi: true, phone: "973194128", opening: "9.00h a 14.00h-16.30h a 20.30h" },
  { shopId: "08", name: "Plusfrésc: AGRAMUNT", address: "AGUSTI ROS, 4\n25310 AGRAMUNT\nLleida España", lat: 41.785215, lng: 1.09806, hasWifi: true, phone: "973391104", opening: "9.00h a 21.00h" },
  { shopId: "09", name: "Plusfrésc: BORDETA", address: "HOSTAL DE LA BORDETA, 40\r\n25001 LLEIDA\r\nLLEIDA", lat: 41.60317, lng: 0.643991, hasWifi: true, phone: "973216434", opening: "9.00h-21.00h" },
  { shopId: "10", name: "Plusfrésc: COMTE BORRELL", address: "COMTE BORRELL, 308\n08029 BARCELONA\nBarcelona ESPAÑA", lat: 41.390527, lng: 2.145501, hasWifi: true, phone: "937872140", opening: "9.00h a 21.00h" },
  { shopId: "12", name: "Plusfrésc: CIUTAT ELISIS", address: "CAMÍ DE PICOS, 6\n25001 LLEIDA\nLLEIDA ESPAÑA", lat: 41.612504, lng: 0.634158, hasWifi: true, phone: "973214408", opening: "9.00h-21.00h" },
  { shopId: "13", name: "Plusfrésc: ALMACELLES", address: "BARÓ D'ESPONELLA, 13\n25100 ALMACELLES\nLLEIDA ESPAÑA", lat: 41.729548, lng: 0.441063, hasWifi: true, phone: "973741568", opening: "dill-dis 9.00h a 21.00h" },
  { shopId: "14", name: "Plusfrésc: AITONA", address: "SINOGA, 16\n25182 AITONA\nLleida ESPAÑA", lat: 41.49448, lng: 0.459469, hasWifi: true, phone: "973794801", opening: "dll-dss 9.00h a 14.00h- 17.00h a 21.00h" },
  { shopId: "15", name: "Plusfrésc: BELL.LLOC", address: "PAU CASALS, 7\n\n25220 BELL-LLOC\nLLEIDA ESPAÑA", lat: 41.6305245, lng: 0.7791356, hasWifi: true, phone: "973717076", opening: "dll-dss 9:00-14:00/17:00-20:30" },
  { shopId: "16", name: "Plusfrésc: TEODORA", address: "TEODORA LAMADRID,21-23\n08022 BARCELONA\nBarcelona ESPAÑA", lat: 41.4064139, lng: 2.1372554, hasWifi: true, phone: "934177384", opening: "9.00h-21.00h" },
  { shopId: "17", name: "Plusfrésc: MOLLERUSSA", address: "AV. LA PAU, 27-29\n25230 MOLLERUSSA\nLleida ESPAÑA", lat: 41.628278, lng: 0.900421, hasWifi: true, phone: "973600810", opening: "9.00h-21.00h" },
  { shopId: "18", name: "Plusfrésc: SOSES", address: "VIA, 1\n25181 SOSES\nLLEIDA ESPAÑA", lat: 41.533396, lng: 0.490543, hasWifi: false, phone: "973797845", opening: "dill-div 9.00h a 13.30h - 17.00h a 20.00h dissabte 9.00h a 13.30h" },
  { shopId: "19", name: "Plusfrésc: VILAFORTUNY", address: "MAS DE CLARIANA, 56\r\n43850 VILAFORTUNY(CAMBRILS\r\nTARRAGONA", lat: 41.079611, lng: 1.10335, hasWifi: true, phone: "977368220", opening: "dll-dss: 9.00h-21.00h dium 9.00h a 14.30h" },
  { shopId: "20", name: "Plusfrésc: NICARAGUA", address: "NICARAGUA, 128-138\n08029 BARCELONA\nBarcelona ESPAÑA", lat: 41.3868988, lng: 2.134993, hasWifi: true, phone: "934196471", opening: "9.00h a 14.30h -17.00h a 21.30h" },
  { shopId: "21", name: "Plusfrésc: PI I MARAGALL", address: "PI I MARGALL, 32\r\n25004 LLEIDA\r\nLLEIDA", lat: 41.621298, lng: 0.627669, hasWifi: true, phone: "973242152", opening: "9.00h-21.00h" },
  { shopId: "22", name: "Plusfrésc: ALMENAR", address: "AV. LLEIDA, 29\n25126 ALMENAR\nLLEIDA ESPAÑA", lat: 41.794463, lng: 0.570772, hasWifi: true, phone: "973770874", opening: "9.00h-21.00h" },
  { shopId: "23", name: "Plusfrésc: ALFARRAS", address: "AV.LLEIDA, 40\n25120 ALFARRAS\nLLEIDA ESPAÑA", lat: 41.828232, lng: 0.56907, hasWifi: true, phone: "973760454", opening: "9.00h-21.00h" },
  { shopId: "24", name: "Plusfrésc: SUDANELL", address: "SEGRE, 1\r\n25173 SUDANELL\r\nLLEIDA", lat: 41.55703, lng: 0.566482, hasWifi: true, phone: "973258250", opening: "9.00h a 13.30h -17.00h a 20.00h" },
  { shopId: "25", name: "Plusfrésc: BLONDEL", address: "BLONDEL, 96\r\n25002 LLEIDA\r\nLLEIDA", lat: 41.611582, lng: 0.622124, hasWifi: true, phone: "973266077", opening: "9.00h a 21.00h" },
  { shopId: "26", name: "Plusfrésc: TREMP", address: "PL.CAPDEVILA, 20\r\n25620 TREMP\r\nLLEIDA", lat: 42.168148, lng: 0.895383, hasWifi: true, phone: "973650962", opening: "9.00h a 21.00h" },
  { shopId: "27", name: "Plusfrésc: SECÀ", address: "LLIBERTAT,63\n25005 LLEIDA\nLLEIDA ESPAÑA", lat: 41.633354, lng: 0.630569, hasWifi: true, phone: "973239200", opening: "9.00h a 14.30h -17.00h a 21.00h" },
  { shopId: "28", name: "Plusfrésc: BORGES BLANQUES", address: "DOCTOR JOSEP TRUETA, 1\n25400 LES BORGES BLANQUES\nLLEIDA ESPAÑA", lat: 41.518087, lng: 0.867548, hasWifi: true, phone: "973143725", opening: "9.00h-21.00h" },
  { shopId: "29", name: "Plusfrésc: PONTS", address: "CARRER POMPEU FABRA, 9\n25740 PONTS\nLLEIDA ESPAÑA", lat: 41.913948, lng: 1.1827683, hasWifi: true, phone: "973586805", opening: "9.00h a 14.00h - 16.30 a 20.30h div i dis 9.00h a 20.30h" },
  { shopId: "30", name: "Plusfrésc: POBLA", address: "AV. MADRID, 1\n25500 POBLA SEGUR\nLLEIDA ESPAÑA", lat: 42.249715, lng: 0.96616, hasWifi: false, phone: "973680292", opening: "9.00h a 13.30h -16.00h a 20.30h" },
  { shopId: "31", name: "Plusfrésc: LINYOLA", address: "PI MARGALL, 1\n25240 LINYOLA\nLLEIDA ESPAÑA", lat: 41.71107, lng: 0.90479, hasWifi: true, phone: "973575697", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "32", name: "Plusfrésc: MEQUINENÇA", address: " CARRETERA DE FRAGA,21\n50170 MEQUINENZA\nZaragoza ESPAÑA", lat: 41.372718, lng: 0.302726, hasWifi: true, phone: "974465220", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "33", name: "Plusfrésc: TARRAGONA", address: "Avinguda de Roma, 11\n43005 TARRAGONA\nTarragona ESPAÑA", lat: 41.118675, lng: 1.2387686, hasWifi: true, phone: "977 89 78 32", opening: "9.00h-21.00h" },
  { shopId: "34", name: "Plusfrésc: PARIS", address: "PARIS, 44\n08029 BARCELONA\nBarcelona ESPAÑA", lat: 41.3858689, lng: 2.141023, hasWifi: true, phone: "933211009", opening: "9.00h-21.00h" },
  { shopId: "35", name: "Plusfrésc: TORREFARRERA", address: "VERGE DE MONTSERRAT, 4\r\n25123 TORREFARRERA\r\nLLEIDA", lat: 41.674082, lng: 0.607272, hasWifi: true, phone: "973751037", opening: "9.00h-21.00h" },
  { shopId: "36", name: "Plusfrésc: TARREGA ", address: "AV.CATALUNYA, 67-69\n25300 TARREGA\nLLEIDA ESPAÑA", lat: 41.647409, lng: 1.133863, hasWifi: true, phone: "973502164", opening: "9.00h-21.00h" },
  { shopId: "37", name: "Plusfrésc: BALAGUERII", address: "AVALL, 22\r\n25600 BALAGUER\r\nLLEIDA", lat: 41.790428, lng: 0.806028, hasWifi: true, phone: "973447985", opening: "9.30h a 14.00h -17.00h a 21.00h" },
  { shopId: "38", name: "Plusfrésc: FLIX", address: "PLAÇA MERCAT, S/N\n43750 FLIX\nTarragona ESPAÑA", lat: 41.2316, lng: 0.552111, hasWifi: true, phone: "977410259", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "39", name: "Plusfrésc: BELLPUIG", address: "AV CATALUNYA, 62\n25250 BELLPUIG\nLleida España", lat: 41.630024, lng: 1.01225, hasWifi: true, phone: "973322358", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "40", name: "Plusfrésc: LA SEU", address: "MARE JANER, 53\n25700 LA SEU\nLLEIDA ESPAÑA", lat: 42.353918, lng: 1.455841, hasWifi: true, phone: "973353190", opening: "9.00h-21.00h" },
  { shopId: "41", name: "Plusfrésc: SEROS", address: "MAJOR, 1\r\n25183 SEROS\r\nLLEIDA", lat: 41.463289, lng: 0.409871, hasWifi: true, phone: "973780625", opening: "9.00h a 13.30h -17.00h a 20.00h" },
  { shopId: "42", name: "Plusfrésc: PORQUERES", address: "ALC.PORQUERES, 44\n25008 LLEIDA\nLleida ESPAÑA", lat: 41.624349, lng: 0.623104, hasWifi: true, phone: "973220713", opening: "9.00h-21.00h" },
  { shopId: "43", name: "Plusfrésc: MARIOLA", address: "PL.GALICIA, S/N\r\n25003 LLEIDA\r\nLLEIDA", lat: 41.613122, lng: 0.611779, hasWifi: true, phone: "973281625", opening: "9.00h a 14.30h -17.00h a 21.00h" },
  { shopId: "44", name: "Plusfrésc: CAP PONT", address: "ST.JOAN DE MATA, 2  AV VALENCIA, 2\n25001 LLEIDA\nLLEIDA ESPAÑA", lat: 41.611591, lng: 0.6259106, hasWifi: true, phone: "973211798", opening: "9.00h-21.00h" },
  { shopId: "45", name: "Plusfrésc: TEMPLERS", address: "TEMPLERS, 13\r\n25002 LLEIDA\r\nLLEIDA", lat: 41.610936, lng: 0.616188, hasWifi: true, phone: "973275604", opening: "9.00h-21.00h" },
  { shopId: "46", name: "Plusfrésc: C.BOLEDA", address: "C.BOLEDA, 10-12\r\n25006 LLEIDA\r\nLLEIDA", lat: 41.619955, lng: 0.612673, hasWifi: true, phone: "973 27 13 94", opening: "9.00h-21.00h" },
  { shopId: "47", name: "Plusfrésc: ALCOLETGE", address: "VERGE DEL CARME, 20\n25660 ALCOLETGE\nLLEIDA ESPAÑA", lat: 41.648341, lng: 0.695261, hasWifi: true, phone: "973197308", opening: "9.00h a 14.00h -17.00h a 21.00h / div i diss 9.00h a 21.00h" },
  { shopId: "48", name: "Plusfrésc: MOLLERUSSA II", address: "C/FERRER I BUSQUETS, 9\n25230 MOLLERUSSA\nLLEIDA ESPAÑA", lat: 41.630148, lng: 0.8891823, hasWifi: true, phone: "973 60 24 48", opening: "9.00h-21.00h" },
  { shopId: "49", name: "Plusfrésc: PUIGVERD", address: "NOU, 17\n25153 PUIGVERD DE LLEIDA\nLleida España", lat: 41.543953, lng: 0.735116, hasWifi: true, phone: "973167391", opening: "9.00h a 13.30h -17.00h a 20.00h" },
  { shopId: "50", name: "Plusfrésc: ALGUAIRE", address: "C/LLADONOSA PUJOL, 8\n25125 ALGUAIRE\nLLEIDA ESPAÑA", lat: 41.7371, lng: 0.58651, hasWifi: true, phone: "973757248", opening: "9.00h-21.00h" },
  { shopId: "51", name: "Plusfrésc: BARO MAIALS", address: "BARO DE MAIALS, 44\n25005 LLEIDA\nLLEIDA ESPAÑA", lat: 41.622377, lng: 0.6351, hasWifi: true, phone: "973239490", opening: "9.00h-21.00h" },
  { shopId: "52", name: "Plusfrésc: PONT DE SUERT", address: "VICTORIANO MUÑOZ, S/N\n25520 EL PONT DE SUERT\nLLEIDA ESPAÑA", lat: 42.411209, lng: 0.740499, hasWifi: true, phone: "973691200", opening: "9.00h-20.30h" },
  { shopId: "53", name: "Plusfrésc: L'HOSPITALET", address: "RAMBLA JUST OLIVERES,42\n08901 HOSPITALET DE LLOBREGAT\nBarcelona ESPAÑA", lat: 41.362005, lng: 2.100987, hasWifi: true, phone: "93 338 51 41", opening: "9.00h-21.00h" },
  { shopId: "54", name: "Plusfrésc: ALBESA", address: "CARRER DEL POETA FERMÍ PALAU, 4\n25135 ALBESA\nLLEIDA ESPAÑA", lat: 41.7517618, lng: 0.6545171, hasWifi: true, phone: "973443536", opening: "9.00h 14.00h -16.30h 20.30h" },
  { shopId: "55", name: "Plusfrésc: PIUS XII", address: "PIUS XII, 13\r\n25003 LLEIDA\r\nLLEIDA", lat: 41.6147, lng: 0.615207, hasWifi: true, phone: "973525154", opening: "9.00h-21.00h" },
  { shopId: "56", name: "Plusfrésc: PALAU ANGLESOLA", address: "CALLE FONT, 8-10\n25243 EL PALAU D'ANGLESOLA\nLLEIDA ESPAÑA", lat: 41.6486202, lng: 0.8756013, hasWifi: true, phone: "973612246", opening: "9:00 14:00h - 17:00-20:30h" },
  { shopId: "57", name: "Plusfrésc: BELLVIS", address: "PASSEIG URGELL, S/N\r\n25142 BELLVIS\r\nLLEIDA", lat: 41.671082, lng: 0.817102, hasWifi: false, phone: "690157669", opening: "9.00h-20.00h" },
  { shopId: "58", name: "Plusfrésc: MANRESA", address: "PASSEIG PERE III, 89-93\n08242 MANRESA\nBarcelona ESPAÑA", lat: 41.729845, lng: 1.830727, hasWifi: true, phone: "938746857", opening: "9.00h-21.00h" },
  { shopId: "59", name: "Plusfrésc: ALCARRAS", address: "SEGON PASSEIG RONDA, 31\n\n25180 ALCARRAS\nLLEIDA ESPAÑA", lat: 41.568377, lng: 0.522887, hasWifi: true, phone: "973784279", opening: "9.00h-21.00h" },
  { shopId: "60", name: "Plusfrésc: ARTESA DE SEGRE", address: " AV.EDUARD MALUQUER,9\n25730 ARTESA DE SEGRE\nLLEIDA ESPAÑA", lat: 41.894148, lng: 1.044087, hasWifi: true, phone: "973402324", opening: "dill-dij 9.00h a 14.00h - 17.00 a 21.00 div-dis 9.00h a 21.00h" },
  { shopId: "61", name: "Plusfrésc: BALAGUER III", address: "URGELL, 19\n25600 BALAGUER\nLLEIDA ESPAÑA", lat: 41.792627, lng: 0.812055, hasWifi: true, phone: "973448666", opening: "9.00h-21.00h" },
  { shopId: "62", name: "Plusfrésc: ALPICAT", address: "LLEIDA, 100\n25110 ALPICAT\nLLEIDA ESPAÑA", lat: 41.663132, lng: 0.556623, hasWifi: true, phone: "973737749", opening: "9.00h-21.00h" },
  { shopId: "63", name: "Plusfrésc: LLARDECANS", address: "ONZE DE SETEMBRE, S/N\n25186 LLARDECANS\nLleida ESPAÑA", lat: 41.372772, lng: 0.550837, hasWifi: false, phone: "973130409", opening: "dill 17.00h-20.00h dim-dij 9.30h-13.30h div 9.30h a 13.30h - 17.00h a 20.00h dis 9.30h a 13.30h" },
  { shopId: "64", name: "Plusfrésc: CORBINS", address: "MAGISTERI, 2\n25137 CORBINS\nLLEIDA ESPAÑA", lat: 41.6913805, lng: 0.6918348, hasWifi: true, phone: "973174458", opening: "9:00 14:00h - 17:00 20:30h" },
  { shopId: "65", name: "Plusfrésc: ROSSELLÓ", address: "AV GUILLEM DE ROSSELLÓ, 2\n25124 ROSSELLO\nLLEIDA ESPAÑA", lat: 41.6939133, lng: 0.5930648, hasWifi: true, phone: "973730062", opening: "9.00h-21.00h" },
  { shopId: "67", name: "SUNKA ", address: "MARTI RUANO, 13\n25006 LLEIDA\nLLEIDA ESPAÑA", lat: 41.617841, lng: 0.618031, hasWifi: true, phone: "973288081", opening: "9.00h-21.00h" },
  { shopId: "68", name: "Plusfrésc: ARBECA", address: "CARRER LA BASSA, 25\n25140 ARBECA\nLLEIDA ESPAÑA", lat: 41.542183, lng: 0.9295421, hasWifi: true, phone: "973160492", opening: "9.00h a 14.00h - 17.00 a 20.30h" },
  { shopId: "69", name: "Plusfrésc: P. SANAHUJA", address: "PLAÇA SANAHUJA, 3\n25007 LLEIDA\nLLEIDA ESPAÑA", lat: 41.616942, lng: 0.631345, hasWifi: true, phone: "973237071", opening: "9.00h a 14.30h -17.00h a 21.00h" },
  { shopId: "70", name: "Plusfrésc: BENAVENT", address: "AV.PAU CASALS, 1\n25132 BENAVENT DE SEGRIA\nLLEIDA ESPAÑA", lat: 41.696114, lng: 0.633167, hasWifi: true, phone: "973777769", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "71", name: "Plusfrésc: NOVA BALAFIA", address: " BARO DE MAIALS, 107-113\n25005 LLEIDA\nLLEIDA ESPAÑA", lat: 41.628594, lng: 0.627078, hasWifi: true, phone: "973228508", opening: "9.00h-21.00h" },
  { shopId: "73", name: "Plusfrésc: CERVERA", address: "C/LLIBERTAT, 30\n25200 CERVERA\nLLEIDA ESPAÑA", lat: 41.673401, lng: 1.274997, hasWifi: true, phone: "973531016", opening: "9.00h-21.00h" },
  { shopId: "74", name: "Plusfrésc: ALBATARREC", address: "PLAÇA SANT SALVADOR, 14\r\n25171 ALBATARREC\r\nLLEIDA", lat: 41.573095, lng: 0.604302, hasWifi: false, phone: "973720242", opening: "9.00h a 13.30h -17.30h a 20.30h diss 9.00h a 13.30h - 18.00h a 20.30h" },
  { shopId: "75", name: "Plusfrésc: PLAÇA EUROPA", address: "ALCALDE PORQUERES, 51\r\n25005 LLEIDA\r\nLLEIDA", lat: 41.626462, lng: 0.622598, hasWifi: true, phone: "973526957", opening: "9.00h-21.00h" },
  { shopId: "76", name: "Plusfrésc: ROVIRA ROURE", address: "AV ALCALDE ROVIRA ROURE, 34\n25006 LLEIDA\nLLEIDA ESPAÑA", lat: 41.6220199, lng: 0.617648, hasWifi: true, phone: "973225465", opening: "9.00h-21.00h" },
  { shopId: "78", name: "Plusfrésc: JUNEDA", address: "IGNASI GAVIN, 25\n25430 JUNEDA\nLLEIDA ESPAÑA", lat: 41.547323, lng: 0.827173, hasWifi: true, phone: "973151406", opening: "9.00h a 14.00h -17.00h a 21.00h" },
  { shopId: "79", name: "Plusfrésc: VIELHA", address: "ETH CASTETH, 19\n25530 VIELHA/VIELLA\nLleida España", lat: 42.703121, lng: 0.791836, hasWifi: true, phone: "973643340", opening: "9.30h-20.30 h" },
  { shopId: "80", name: "Plusfrésc: LA FLORESTA", address: "SANT BLAI, 35\r\n25413 LA FLORESTA\r\nLLEIDA", lat: 41.509528, lng: 0.920402, hasWifi: false, phone: "973140517", opening: "dill tancat / dim-dij 10.00h a 13.00h / div 10.00h a 13.00h - 17.00h a 20.00h / diss 10.00h a 13.00h" },
  { shopId: "81", name: "Plusfrésc: CIUTAT CAMPUS", address: "BARCELONA, 65-69\n25001 LLEIDA\nLLEIDA ESPAÑA", lat: 41.608597, lng: 0.63324, hasWifi: true, phone: "973213788", opening: "9.00h-21.00h" },
  { shopId: "82", name: "Plusfrésc: SORT", address: "AVDA. DE LA GENERALITAT, 15\n25560 SORT\nLleida ESPAÑA", lat: 42.413663, lng: 1.132433, hasWifi: true, phone: "973620447", opening: "9.30h -21.00h" },
  { shopId: "83", name: "Plusfrésc: NONASP", address: "MAELLA, 29\n50794 NONASPE\nZaragoza España", lat: 41.208447, lng: 0.24572, hasWifi: false, phone: "976636360", opening: "dill-div 9.00h a 13.30h - 17.00h a 20.00h diss 9.00h a 13.30h" },
  { shopId: "A0", name: "Plusfrésc: GOLMES", address: "VILANOVA, 2\n25241 GOLMES\nLLEIDA ESPAÑA", lat: 41.63174, lng: 0.93126, hasWifi: true, phone: "973622256", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "A1", name: "Plusfrésc: TERMENS", address: "Plaça Catalunya , 2\n25670 TERMENS\nLLEIDA ESPAÑA", lat: 41.7169004, lng: 0.76046, hasWifi: true, phone: "973180325", opening: "9.00h a 13.30h -17.00h a 20.30h" },
  { shopId: "A3", name: "Plusfrésc: PARC DE L´AIGUA", address: "Avinguda Fontanet, 47\n25001 LLEIDA\nLLEIDA ESPAÑA", lat: 41.6026329, lng: 0.6401152, hasWifi: true, phone: "973290328", opening: "9.00h-21.00h" },
  { shopId: "A4", name: "Plusfrésc: MUNTANER", address: "CARRER MUNTANER, 177\n08036 BARCELONA\nBarcelona ESPAÑA", lat: 41.3921396, lng: 2.151985, hasWifi: true, phone: "933400406", opening: "9.00h a 14.30h -17.00h a 21.00h" },
  { shopId: "A6", name: "Plusfrésc: ARTESA DE LLEIDA", address: "C/ LES ERES, 12\nARTESA DE LLEIDA\n25150 ARTESA DE LLEIDA\nLLEIDA ESPAÑA", lat: 41.5552839, lng: 0.7041525, hasWifi: true, phone: "973200057", opening: "9.00h a 13.30h -17.30h a 20.30h" },
  { shopId: "A7", name: "Plusfrésc: ANGLESOLA", address: "AV. CATALUNYA, 33\n\n25320 ANGLESOLA\nLLEIDA ESPAÑA", lat: 41.6571835, lng: 1.0809405, hasWifi: true, phone: "973291857", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "A8", name: "Plusfrésc: DALMAU", address: "Avinguda de l'Exèrcit, 44\n25194 LLEIDA\nLLEIDA ESPAÑA", lat: 41.6055131198, lng: 0.61115370385, hasWifi: true, phone: "973252600", opening: "6.00h-22.00h" },
  { shopId: "A9", name: "Plusfrésc: BELLVER", address: "CATALUNYA, 24\n25720 BELLVER DE CERDANYA\nLLEIDA ESPAÑA", lat: 42.368845, lng: 1.7729884, hasWifi: true, phone: "973194181", opening: "9:00h-20:30h" },
  { shopId: "B0", name: "Plusfrésc: TERRASSA", address: "FRANCESC SALVANS, 71\n08225 TERRASSA\nBarcelona ESPAÑA", lat: 41.5744825, lng: 2.010116, hasWifi: true, phone: "934512215", opening: "9.00h-21.00h" },
  { shopId: "B1", name: "Plusfrésc: CIUTAT JARDI", address: "Carrer l'Olivera, 38\n25199 LLEIDA\nLLEIDA ESPAÑA", lat: 41.630551, lng: 0.593236, hasWifi: true, phone: "973049098", opening: "9.00h-21.00h" },
  { shopId: "B2", name: "Plusfrésc: ESTERRI D'ANEU PROPIA", address: "MAJOR, 72\n\n25580 ESTERRI D'ANEU\nLLEIDA ESPAÑA", lat: 42.6239032, lng: 1.1235644, hasWifi: true, phone: "973 44 55 58", opening: "9.00h a 14.00h -17.00h a 20.30h" },
  { shopId: "B3", name: "Plusfrésc: MANRESA PL.PORXADA", address: "C/ MURALLA DEL CARMEN, 10-12\n08241 MANRESA\nBarcelona ESPAÑA", lat: 41.7254331, lng: 1.822744, hasWifi: true, phone: "930501865", opening: "9.00h-21.00h" },
  { shopId: "B4", name: "Plusfrésc: INDUSTRIA BCN", address: "C/INDUSTRIA, 90-92\n08025 BARCELONA\nBarcelona ESPAÑA", lat: 41.406494, lng: 2.1679251, hasWifi: true, phone: "930501854", opening: "9.00h-21.00h" },
  { shopId: "B5", name: "Plusfrésc: MATARÓ", address: "C/JAUME RECODER, 16\n08301 MATARO\nBarcelona ESPAÑA", lat: 41.5349288, lng: 2.441805, hasWifi: true, phone: "933237343", opening: "9.00h-21.00h" },
];
