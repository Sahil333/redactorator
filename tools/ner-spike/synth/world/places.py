"""Address parts, written for this spike. Cities, states and the first digits of
their ZIP codes and PINs are real so that they go together plausibly; streets,
buildings, localities and villages are composed from the parts here.
"""

from __future__ import annotations

from .names import w

# ---------------------------------------------------------------- United States

# (city, state, first three digits of the ZIP code)
US_CITIES = (
    ("New York", "NY", "100"), ("Brooklyn", "NY", "112"), ("Buffalo", "NY", "142"), ("Albany", "NY", "122"),
    ("Newark", "NJ", "071"), ("Jersey City", "NJ", "073"), ("Edison", "NJ", "088"), ("Fort Lee", "NJ", "070"),
    ("Philadelphia", "PA", "191"), ("Pittsburgh", "PA", "152"), ("Boston", "MA", "021"), ("Worcester", "MA", "016"),
    ("Hartford", "CT", "061"), ("Providence", "RI", "029"), ("Baltimore", "MD", "212"), ("Silver Spring", "MD", "209"),
    ("Arlington", "VA", "222"), ("Richmond", "VA", "232"), ("Charlotte", "NC", "282"), ("Raleigh", "NC", "276"),
    ("Winston-Salem", "NC", "271"), ("Atlanta", "GA", "303"), ("Savannah", "GA", "314"), ("Miami", "FL", "331"),
    ("Orlando", "FL", "328"), ("Tampa", "FL", "336"), ("Jacksonville", "FL", "322"), ("Nashville", "TN", "372"),
    ("Memphis", "TN", "381"), ("Birmingham", "AL", "352"), ("New Orleans", "LA", "701"), ("Houston", "TX", "770"),
    ("Dallas", "TX", "752"), ("San Antonio", "TX", "782"), ("Austin", "TX", "787"), ("El Paso", "TX", "799"),
    ("Laredo", "TX", "780"), ("Oklahoma City", "OK", "731"), ("Chicago", "IL", "606"), ("Naperville", "IL", "605"),
    ("Detroit", "MI", "482"), ("Dearborn", "MI", "481"), ("Grand Rapids", "MI", "495"), ("Sault Ste. Marie", "MI", "497"),
    ("Columbus", "OH", "432"), ("Cleveland", "OH", "441"), ("Dayton", "OH", "454"), ("Indianapolis", "IN", "462"),
    ("Milwaukee", "WI", "532"), ("Minneapolis", "MN", "554"), ("St. Louis", "MO", "631"), ("Kansas City", "MO", "641"),
    ("Omaha", "NE", "681"), ("Denver", "CO", "802"), ("Phoenix", "AZ", "850"), ("Tucson", "AZ", "857"),
    ("Albuquerque", "NM", "871"), ("Salt Lake City", "UT", "841"), ("Las Vegas", "NV", "891"), ("Los Angeles", "CA", "900"),
    ("San Diego", "CA", "921"), ("San Jose", "CA", "951"), ("Fresno", "CA", "937"), ("Sacramento", "CA", "958"),
    ("Oakland", "CA", "946"), ("Seattle", "WA", "981"), ("Portland", "OR", "972"), ("Boise", "ID", "837"),
    ("Coeur d'Alene", "ID", "838"), ("Anchorage", "AK", "995"), ("Honolulu", "HI", "968"),
)  # fmt: skip
US_TOWNS = (
    ("Hays", "KS", "676"), ("Dodge City", "KS", "678"), ("Bozeman", "MT", "597"), ("Ames", "IA", "500"), ("Cheyenne", "WY", "820"),
    ("Bismarck", "ND", "585"), ("Lewiston", "ME", "042"), ("Rutland", "VT", "057"), ("Tupelo", "MS", "388"), ("Elko", "NV", "898"),
    ("Paris", "TX", "754"), ("Harlan", "KY", "408"), ("Beckley", "WV", "258"), ("Kearney", "NE", "688"),
)  # fmt: skip
US_STREET = w(
    "Oak Maple Cedar Pine Elm Walnut Willow Birch Main Church Park Lake Hill Ridge Valley River Spring Mill Washington Lincoln "
    "Jefferson Madison Franklin Jackson Adams Monroe Highland Sunset Meadow Forest Garden Orchard Prospect Pleasant Chestnut "
    "Sycamore Magnolia Peachtree Juniper Aspen Saguaro Mesquite Cottonwood Hickory Dogwood Cherry_Hill Fox_Run Deer_Creek "
    "Cedar_Ridge Old_Mill Stony_Brook Quail_Hollow Indian_Springs Briarwood Kensington Wellington Brookside Riverside "
    "El_Camino_Real Via_Del_Rey Calle_Sol Avenida_Del_Mar Martin_Luther_King_Jr. Cesar_Chavez"
)
US_SUFFIX = w("St St Street Ave Ave Avenue Rd Road Blvd Dr Dr Drive Ln Lane Ct Pl Way Ter Pkwy Hwy Cir Loop Trl")
US_UNIT = ("Apt {n}", "Apt. {n}", "Apt {n}{l}", "Ste {h}", "Suite {h}", "Unit {n}", "# {n}{l}", "#{n}", "Fl {f}", "Apt {f}{l}")
US_MILITARY = (("APO", "AE", "090"), ("APO", "AE", "092"), ("FPO", "AE", "095"), ("APO", "AP", "962"), ("FPO", "AP", "966"), ("DPO", "AE", "098"), ("APO", "AA", "340"))

# ------------------------------------------------------------------------ India

# (town, district, state, first three digits of the PIN, region)
IN_CITIES = (
    ("Lucknow", "Lucknow", "Uttar Pradesh", "226", "north"), ("Kanpur", "Kanpur Nagar", "Uttar Pradesh", "208", "north"),
    ("Varanasi", "Varanasi", "Uttar Pradesh", "221", "north"), ("Prayagraj", "Prayagraj", "Uttar Pradesh", "211", "north"),
    ("Agra", "Agra", "Uttar Pradesh", "282", "north"), ("Ghaziabad", "Ghaziabad", "Uttar Pradesh", "201", "north"),
    ("Noida", "Gautam Buddh Nagar", "Uttar Pradesh", "201", "north"), ("Patna", "Patna", "Bihar", "800", "north"),
    ("Gaya", "Gaya", "Bihar", "823", "north"), ("Jaipur", "Jaipur", "Rajasthan", "302", "north"),
    ("Jodhpur", "Jodhpur", "Rajasthan", "342", "north"), ("Bhopal", "Bhopal", "Madhya Pradesh", "462", "north"),
    ("Indore", "Indore", "Madhya Pradesh", "452", "north"), ("New Delhi", "New Delhi", "Delhi", "110", "north"),
    ("Gurugram", "Gurugram", "Haryana", "122", "north"), ("Faridabad", "Faridabad", "Haryana", "121", "north"),
    ("Chandigarh", "Chandigarh", "Chandigarh", "160", "north"), ("Ludhiana", "Ludhiana", "Punjab", "141", "north"),
    ("Amritsar", "Amritsar", "Punjab", "143", "north"), ("Jalandhar", "Jalandhar", "Punjab", "144", "north"),
    ("Dehradun", "Dehradun", "Uttarakhand", "248", "north"), ("Ranchi", "Ranchi", "Jharkhand", "834", "north"),
    ("Raipur", "Raipur", "Chhattisgarh", "492", "north"),
    ("Ahmedabad", "Ahmedabad", "Gujarat", "380", "west"), ("Surat", "Surat", "Gujarat", "395", "west"),
    ("Vadodara", "Vadodara", "Gujarat", "390", "west"), ("Rajkot", "Rajkot", "Gujarat", "360", "west"),
    ("Mumbai", "Mumbai Suburban", "Maharashtra", "400", "west"), ("Thane", "Thane", "Maharashtra", "400", "west"),
    ("Pune", "Pune", "Maharashtra", "411", "west"), ("Nagpur", "Nagpur", "Maharashtra", "440", "west"),
    ("Nashik", "Nashik", "Maharashtra", "422", "west"), ("Kolhapur", "Kolhapur", "Maharashtra", "416", "west"),
    ("Panaji", "North Goa", "Goa", "403", "west"),
    ("Chennai", "Chennai", "Tamil Nadu", "600", "tamil"), ("Coimbatore", "Coimbatore", "Tamil Nadu", "641", "tamil"),
    ("Madurai", "Madurai", "Tamil Nadu", "625", "tamil"), ("Tiruchirappalli", "Tiruchirappalli", "Tamil Nadu", "620", "tamil"),
    ("Salem", "Salem", "Tamil Nadu", "636", "tamil"),
    ("Hyderabad", "Hyderabad", "Telangana", "500", "telugu"), ("Warangal", "Hanumakonda", "Telangana", "506", "telugu"),
    ("Vijayawada", "NTR", "Andhra Pradesh", "520", "telugu"), ("Visakhapatnam", "Visakhapatnam", "Andhra Pradesh", "530", "telugu"),
    ("Guntur", "Guntur", "Andhra Pradesh", "522", "telugu"), ("Tirupati", "Tirupati", "Andhra Pradesh", "517", "telugu"),
    ("Bengaluru", "Bengaluru Urban", "Karnataka", "560", "south"), ("Mysuru", "Mysuru", "Karnataka", "570", "south"),
    ("Mangaluru", "Dakshina Kannada", "Karnataka", "575", "south"), ("Hubballi", "Dharwad", "Karnataka", "580", "south"),
    ("Kochi", "Ernakulam", "Kerala", "682", "south"), ("Thiruvananthapuram", "Thiruvananthapuram", "Kerala", "695", "south"),
    ("Kozhikode", "Kozhikode", "Kerala", "673", "south"), ("Thrissur", "Thrissur", "Kerala", "680", "south"),
    ("Kolkata", "Kolkata", "West Bengal", "700", "east"), ("Howrah", "Howrah", "West Bengal", "711", "east"),
    ("Siliguri", "Darjeeling", "West Bengal", "734", "east"), ("Bhubaneswar", "Khordha", "Odisha", "751", "east"),
    ("Cuttack", "Cuttack", "Odisha", "753", "east"), ("Guwahati", "Kamrup Metropolitan", "Assam", "781", "east"),
    ("Dibrugarh", "Dibrugarh", "Assam", "786", "east"),
)  # fmt: skip
ORIGIN_REGIONS = {
    "in-hindi-belt": ("north",), "in-gujarati-marathi": ("west",), "in-tamil": ("tamil",), "in-telugu": ("telugu",),
    "in-kannada-malayalam": ("south",), "in-bengali-odia-assamese": ("east",),
    "in-muslim-christian-parsi": ("north", "west", "telugu", "south", "east"),
}  # fmt: skip

IN_UNIT = {
    "any": ("Flat No. {n}", "Flat {f}0{d}", "House No. {h}", "Plot No. {n}", "No. {n}", "#{n}", "{L}-{f}0{d}", "Shop No. {d}", "Qtr No. {n}/{L}"),
    "north": ("H.No. {h}", "{L}-{n}/{d}", "House No. {h}, Sector {s}", "Flat No. {f}0{d}, Tower {L}"),
    "west": ("Flat No. {f}0{d}, {L} Wing", "Room No. {n}", "Block No. {d}, {f}th Floor", "Bungalow No. {d}"),
    "tamil": ("Old No. {n} New No. {h}", "No. {n}/{d}", "Door No. {n}"),
    "telugu": ("D.No. {d}-{n}-{h}/{L}", "H.No. {d}-{d}-{h}/{n}/{L}", "Flat No. {f}0{d}"),
    "south": ("No. {n}, {d}th Cross", "#{n}, {d}th Main", "Door No. {n}/{h}"),
    "east": ("Flat {L}{d}", "Premises No. {n}/{d}", "Holding No. {h}"),
}  # fmt: skip
IN_BUILDING_A = w(
    "Shanti Sai Krishna Ganga Lakshmi Shree_Ganesh Om Ashirwad Green_Valley Silver_Oak Sunrise Royal Vrindavan Gokul Anand Sagar "
    "Kailash Swastik Navkar Panchsheel Sapphire Emerald Sai_Krupa Shiv_Kripa Rajhans Neelkanth Mangalam Sri_Venkata Kaveri Tulsi"
)
IN_BUILDING_B = w("Apartments Residency Heights Towers Enclave Co-op_Housing_Society CHS_Ltd Complex Villa Niwas Bhavan Sadan Kunj Arcade Plaza Mansion")
IN_LANDMARK_AT = w("Near Near Opp. Behind Beside")
IN_LANDMARK = w(
    "Hanuman_Mandir Shiv_Temple Govt._Hospital Railway_Station Bus_Stand Post_Office Police_Station Municipal_School Water_Tank "
    "Petrol_Pump Jama_Masjid St._Mary's_Church Gurudwara Old_Bus_Depot City_Mall Kali_Bari Panchayat_Office Vegetable_Market Fire_Station"
)
IN_ROAD = {
    "any": w("MG_Road Station_Road Main_Road Link_Road Ring_Road Old_Airport_Road Hospital_Road Market_Road College_Road Temple_Street Bazaar_Road"),
    "north": w("Nehru_Marg Tilak_Marg Sadar_Bazar_Road G.T._Road Civil_Lines_Road Mall_Road"),
    "west": w("S.V._Road L.B.S._Marg Tilak_Road Karve_Road C.G._Road Ashram_Road"),
    "tamil": w("Anna_Salai Avinashi_Road Kamarajar_Salai Big_Street Mettupalayam_Road"),
    "telugu": w("Tank_Bund_Road Bandar_Road Beach_Road Rajiv_Gandhi_Salai"),
    "south": w("17th_Cross_Road 4th_Main_Road Sampige_Road M.G._Road Kaloor-Kadavanthra_Road"),
    "east": w("B.T._Road Jessore_Road G.S._Road Janpath Rasulgarh_Road"),
}  # fmt: skip
IN_AREA_A = w("Gandhi Shastri Rajendra Ashok Vijay Laxmi Ram Krishna Shivaji Netaji Tilak Nehru Patel Indira Kamla Saraswati Durga Anna Kamaraj Subhash Azad Vivekananda")
IN_AREA_B = {
    "any": w("Nagar Nagar Colony Vihar Enclave Park"),
    "north": w("Puram Bagh Ganj Vihar"),
    "west": w("Nagar Wadi Peth Society"),
    "tamil": w("Nagar Puram Pettai"),
    "telugu": w("Nagar Colony Peta"),
    "south": w("Layout Extension Puram"),
    "east": w("Pally Para Sarani"),
}  # fmt: skip
IN_AREA_EXTRA = ("Sector {s}", "Phase {r}", "Ward No. {d}", "{d}th Block")
IN_VILLAGE = {
    "north": (w("Ram Kishan Sultan Shiv Chandan Bhagwan Madho Fateh Hari Sita Moti"), w("pur garh ganj khera nagar abad pura")),
    "west": (w("Wad Shir Kas Ran Mal Pim Sang Vad"), w("gaon wadi pur ner ali")),
    "tamil": (w("Kalla Puthu Mel Keezh Vella Kotta Siru"), w("palayam kuppam ur kurichi patti")),
    "telugu": (w("Kotha Peda Chinna Rama Gopa Venkata"), w("palli peta gudem padu puram")),
    "south": (w("Hosa Chikka Dodda Kalla Kere Nela"), w("halli halli kere pura hosur")),
    "east": (w("Bara Chhota Kalia Ratan Shyam Gopi Sona"), w("pur gram garh para nagar")),
}  # fmt: skip
