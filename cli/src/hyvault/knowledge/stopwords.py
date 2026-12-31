"""French and English stopwords for theme keywords (lowercase; accents kept)."""

ENGLISH = set("""
a about above after again against all almost also although always am among an and another any anyone anything
are around as at be became because become been before being below between both but by can cannot could did do
does doing done down during each either else enough even ever every few first for from further get gets getting
go goes going got had has have having he her here hers herself him himself his how however i if in into is it its
itself just least less let like likely made make makes many may me might more most much must my myself near need
needs neither never new next no nor not nothing now of off often on once one only or other others our ours
ourselves out over own per perhaps quite rather really same say says see seem seems several shall she should
since so some something sometimes still such than that the their theirs them themselves then there these they
thing things this those though through thus to too toward towards two under until up upon us use used uses using
very via was way we well were what whatever when where whether which while who whom whose why will with within
without would yes yet you your yours yourself yourselves etc e.g i.e vs maybe lot lots want wants
yeah yep okay ok right think thinking thought know knew mean means kind sort stuff basically actually
gonna wanna don didn doesn isn wasn aren weren couldn wouldn shouldn won ll ve re different guess pretty
oui ouais bah ben euh hein
""".split())

FRENCH = set("""
à a afin ai aie aient aies ait alors as au aucun aucune auquel aura aurai auraient aurais aurait auras aurez auriez
aurions aurons auront aussi autre autres aux auxquelles auxquels avaient avais avait avant avec avez aviez avions
avoir avons ayant ayez ayons bon c ça car ce ceci cela celle celles celui cependant certain certaines certains ces
cet cette ceux chaque chez ci comme comment d dans de dedans dehors depuis des desquelles desquels dessous dessus
deux doit donc dont du duquel durant dès déjà elle elles en encore entre est et étaient étais était étant été
être eu eue eues eurent eus eusse eut eux fait faire fais faites fois font furent fut fûmes hors ici il ils j je
jusqu jusque l la là laquelle le lequel les lesquelles lesquels leur leurs lors lorsque lui m ma mais me même
mêmes mes moi moins mon n ne ni non nos notre nous on ont ou où par parce parmi pas pendant peu peut peuvent peux
plus plutôt pour pourquoi pourrait puis qu quand que quel quelle quelles quels qui quoi s sa sans se sera serai
seraient serais serait seras serez seriez serions serons seront ses si sien sienne siennes siens soi soient sois
soit sommes son sont sous soyez soyons suis sur t ta tandis te tel telle telles tels tes toi ton tous tout toute
toutes très trop tu un une unes uns v va vais vers voici voilà vont vos votre vous y avoir être faut fallait
chose choses truc trucs genre bien beaucoup assez vraiment aussi juste peut-être quelque quelques chacun chacune
selon sinon ainsi après avant toujours jamais souvent déjà enfin donc voir vois voit dit dire dis cas façon
mieux aide aident permet permettent demande demandent devrait doivent faut besoin rester reste
""".split())

# Words that say nothing about a theme (Markdown section names, note scaffolding).
SCAFFOLDING = set("""
note notes lien liens link links voir see todo idée idées idea ideas nb ps cf ref refs http https www com org
résumé summary abstract titre title auteurs authors année year revue venue
""".split())

ALL = ENGLISH | FRENCH | SCAFFOLDING

# Words too common to name a theme unless a theme uses them much more than the rest of the vault
# (see themes.GENERIC_LIFT).
GENERIC = set("""
question questions system systems time times data model models analysis analyses result results problem problems
people person thing part parts case cases point points fact facts level levels number numbers example examples
work works working way ways help talk talks mind life world group groups process type types form forms
use useful important different good bad great little big small high low long short end start
information everyone everybody someone possible associated related based general specific basic real
année années jour jours temps système systèmes donnée données modèle modèles analyse analyses résultat résultats
problème problèmes gens personne personnes partie parties point points niveau niveaux nombre exemple exemples
travail travaux manière moyen moyens vie monde groupe groupes processus forme formes important importante
différent différents différente bon bonne grand grande petit petite possible possibles mot mots sens mal
""".split())

# Kept out of displayed keywords (notes stay as they are).
PROFANITY = set("""
fuck fucks fucking fucked fucker motherfucker shit shits shitty bullshit bitch bitches asshole assholes bastard
dick dicks cock cocks pussy cunt cunts penis penises whore slut wanker twat
merde merdes putain putains pute putes connard connards connasse salope salopes enculé enculés enculer
bite bites couille couilles chatte chier niquer nique bordel batard bâtard
""".split())
