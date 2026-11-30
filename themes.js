/* Pépites — arbre de thèmes par défaut.
   Chaque sous-thème a :
   - q     : une ou plusieurs recherches Wikipédia (matière infinie, piochée au hasard)
   - seeds : des articles de départ choisis à la main (un titre introuvable est retrouvé par recherche)
   Les thèmes se désactivent ou s'ajoutent dans l'onglet « Thèmes » de l'appli. */
(function (G) {
  G.PEPITES_THEMES = [
    { id: 'opera', name: 'Opéra & chant', color: '#6e1530', weight: 1.4, subs: [
      { id: 'voix', name: 'La voix chantée', q: ['chant lyrique', 'technique vocale', 'voix chantée'], seeds: ['Chant lyrique', 'Bel canto', 'Technique vocale', 'Tessiture', 'Vibrato', 'Castrat', 'Contreténor', 'Baryton', 'Basse (voix)', 'Ténor', 'Soprano', 'Formant', 'Larynx', 'Pli vocal', 'Fausset', 'Messa di voce'] },
      { id: 'repertoire', name: 'Répertoire', q: ['opéra livret actes', 'opéra bouffe', 'opéra en trois actes'], seeds: ['Les Noces de Figaro', 'Don Giovanni', 'La Flûte enchantée', 'Così fan tutte', 'Le Barbier de Séville (Rossini)', 'Rigoletto', 'La traviata', 'Otello (Verdi)', 'Falstaff (Verdi)', 'Carmen', 'Pelléas et Mélisande (opéra)', 'Wozzeck', 'Eugène Onéguine (opéra)', 'La Bohème', 'Tosca', 'Dialogues des carmélites', "L'Orfeo", 'Didon et Énée', 'Tristan et Isolde (opéra)', "L'Anneau du Nibelung", 'Don Pasquale', "L'elisir d'amore", 'Peter Grimes', 'Le Château de Barbe-Bleue'] },
      { id: 'compositeurs', name: "Compositeurs d'opéra", q: ["compositeur d'opéras", 'compositeur opéra italien', 'compositeur opéra français'], seeds: ['Claudio Monteverdi', 'Georg Friedrich Haendel', 'Christoph Willibald Gluck', 'Wolfgang Amadeus Mozart', 'Gioachino Rossini', 'Gaetano Donizetti', 'Vincenzo Bellini', 'Giuseppe Verdi', 'Richard Wagner', 'Giacomo Puccini', 'Richard Strauss', 'Francis Poulenc', 'Hans Werner Henze', 'Benjamin Britten', 'Claude Debussy', 'Leoš Janáček', 'Joseph Haydn', 'Jean-Philippe Rameau'] },
      { id: 'chanteurs', name: 'Chanteurs légendaires', q: ['chanteur lyrique baryton', "chanteuse d'opéra soprano", 'basse chanteur opéra'], seeds: ['Maria Callas', 'Enrico Caruso', 'Fédor Chaliapine', 'Dietrich Fischer-Dieskau', 'Pauline Viardot', 'Farinelli', 'Luciano Pavarotti', 'Kathleen Ferrier', 'Gérard Souzay', 'José van Dam', 'Titta Ruffo', 'Manuel García (fils)', 'Jenny Lind', 'Adelina Patti', 'Plácido Domingo', 'Leontyne Price'] },
      { id: 'coulisses', name: 'Histoire & coulisses', q: ["histoire de l'opéra", 'théâtre lyrique salle', 'opéra baroque'], seeds: ["Histoire de l'opéra", 'Opera seria', 'Opera buffa', 'Opéra-comique', 'Querelle des Bouffons', 'Grand opéra', 'Vérisme', 'Livret', 'Claque (spectacle)', 'Palais Garnier', 'La Scala', 'Festival de Bayreuth', 'Metropolitan Opera', 'Surtitrage', 'Prima donna', 'Leitmotiv'] }
    ] },

    { id: 'theatre', name: "Théâtre & jeu d'acteur", color: '#262e6b', weight: 1.3, subs: [
      { id: 'methodes', name: 'Méthodes de jeu', q: ["jeu d'acteur", 'formation du comédien', "méthode d'acteur"], seeds: ['Constantin Stanislavski', 'Système de Stanislavski', 'Actors Studio', 'Lee Strasberg', 'Michael Tchekhov', 'Vsevolod Meyerhold', 'Jerzy Grotowski', 'Jacques Lecoq', 'Stella Adler', 'Sanford Meisner', 'Paradoxe sur le comédien', 'Méthode (art dramatique)'] },
      { id: 'penseurs', name: 'Penseurs de la scène', q: ['théoricien du théâtre', 'metteur en scène théâtre'], seeds: ['Antonin Artaud', 'Le Théâtre et son double', 'Théâtre de la cruauté', 'Bertolt Brecht', 'Distanciation', 'Peter Brook', 'Ariane Mnouchkine', 'Edward Gordon Craig', 'Adolphe Appia', 'Jacques Copeau', 'Louis Jouvet', 'Antoine Vitez', 'Tadeusz Kantor'] },
      { id: 'histoire', name: 'Histoire du théâtre', q: ['histoire du théâtre', 'tragédie théâtre antique', 'théâtre japonais'], seeds: ['Théâtre grec antique', 'Tragédie grecque', "Commedia dell'arte", 'Nô', 'Kabuki', 'Théâtre élisabéthain', 'Molière', 'William Shakespeare', 'Comédie-Française', "Théâtre de l'absurde", 'Jean Racine', 'Anton Tchekhov', 'Henrik Ibsen', 'Samuel Beckett', 'En attendant Godot'] },
      { id: 'scene', name: 'Scène & mise en scène', q: ['mise en scène', 'scénographie théâtre', 'machinerie théâtre'], seeds: ['Mise en scène', 'Scénographie', 'Quatrième mur', 'Machinerie théâtrale', 'Trac', 'Improvisation théâtrale', 'Masque de théâtre', 'Pantomime', 'Deus ex machina', "Théâtre à l'italienne", 'Coup de théâtre'] },
      { id: 'corps', name: 'Corps & présence', q: ['mime corporel', 'expression corporelle théâtre', 'théâtre physique'], seeds: ['Mime', 'Étienne Decroux', 'Marcel Marceau', 'Technique Alexander', 'Méthode Feldenkrais', 'Biomécanique théâtrale', 'Masque neutre'] }
    ] },

    { id: 'musique', name: 'Musique classique', color: '#40257a', weight: 1, subs: [
      { id: 'epoques', name: 'Grandes époques', q: ['musique baroque', 'musique romantique', 'musique médiévale'], seeds: ['Musique baroque', 'Musique de la période classique', 'Musique romantique', 'Musique médiévale', 'Chant grégorien', 'Ars nova', 'Polyphonie', 'Dodécaphonisme', 'Musique sérielle', 'Musique spectrale', 'Musique minimaliste'] },
      { id: 'theorie', name: 'Théorie & oreille', q: ['harmonie musique', 'gamme musicale', 'solfège'], seeds: ['Gamme', 'Tempérament égal', 'Diapason', 'La 440', 'Harmonique (musique)', 'Consonance (musique)', 'Contrepoint', 'Fugue', 'Oreille absolue', 'Solfège', 'Mode (musique)', 'Triton (musique)', 'Cycle des quintes'] },
      { id: 'compositeurs', name: 'Compositeurs', q: ['compositeur allemand', 'compositeur français', 'compositeur russe'], seeds: ['Jean-Sébastien Bach', 'Ludwig van Beethoven', 'Franz Schubert', 'Robert Schumann', 'Clara Schumann', 'Johannes Brahms', 'Gustav Mahler', 'Igor Stravinsky', 'Maurice Ravel', 'Erik Satie', 'Hildegarde de Bingen', 'Arnold Schönberg', 'Frédéric Chopin', 'Piotr Ilitch Tchaïkovski', 'Dmitri Chostakovitch', 'Olivier Messiaen'] },
      { id: 'oeuvres', name: 'Œuvres célèbres', q: ['symphonie création', 'lied cycle', 'œuvre pour orchestre'], seeds: ['Le Sacre du printemps', 'Requiem (Mozart)', 'Symphonie no 9 de Beethoven', 'Boléro (Ravel)', '4′33″', 'Les Quatre Saisons (Vivaldi)', 'Le Clavier bien tempéré', 'Winterreise', 'Dichterliebe', 'Variations Goldberg', 'Carmina Burana', 'Messe en si mineur', 'Quatuor pour la fin du Temps'] },
      { id: 'acoustique', name: 'Instruments & acoustique', q: ['acoustique musicale', 'instrument à cordes', 'facture instrumentale'], seeds: ['Stradivarius', 'Piano', 'Orgue', 'Acoustique musicale', 'Violon', 'Timbre (acoustique)', 'Effet Mozart', 'Réverbération', 'Thérémine', 'Clavecin'] }
    ] },

    { id: 'psycho', name: 'Psychologie & cerveau', color: '#0b5563', weight: 1, subs: [
      { id: 'biais', name: 'Biais cognitifs', q: ['biais cognitif', 'heuristique jugement'], seeds: ['Biais cognitif', 'Biais de confirmation', 'Effet Dunning-Kruger', 'Effet de halo', "Effet d'ancrage", 'Biais du survivant', "Erreur fondamentale d'attribution", 'Effet Barnum', 'Dissonance cognitive', 'Effet Zeigarnik', 'Biais rétrospectif', 'Aversion à la perte'] },
      { id: 'memoire', name: 'Mémoire & apprentissage', q: ['mémoire psychologie', 'apprentissage cognitif'], seeds: ['Mémoire (psychologie)', "Courbe de l'oubli", 'Répétition espacée', 'Effet de position sérielle', 'Méthode des loci', 'Mémoire de travail', 'Neuroplasticité', 'Flow (psychologie)', 'Effet de test', 'Mémoire procédurale', 'Pratique délibérée'] },
      { id: 'emotions', name: 'Émotions & motivation', q: ['émotion psychologie', 'motivation psychologie'], seeds: ['Émotion', "Théorie de l'autodétermination", 'Motivation intrinsèque', 'Pyramide des besoins', 'Résilience (psychologie)', "Syndrome de l'imposteur", 'Effet placebo', 'Loi de Yerkes et Dodson', 'Intelligence émotionnelle'] },
      { id: 'experiences', name: 'Expériences célèbres', q: ['expérience de psychologie sociale', 'expérience psychologie'], seeds: ['Expérience de Milgram', 'Expérience de Stanford', 'Expérience de Asch', 'Expérience de la guimauve', 'Expérience du petit Albert', 'Conditionnement classique', 'Résignation acquise', 'Effet Pygmalion', 'Crise de la reproductibilité', 'Gorille invisible', 'Effet du témoin'] },
      { id: 'cerveau', name: 'Cerveau & perception', q: ['neurosciences cerveau', 'perception cerveau'], seeds: ['Cerveau humain', 'Neurone', 'Dopamine', 'Neurone miroir', 'Sommeil', 'Rêve', 'Synesthésie', 'Mot sur le bout de la langue', 'Effet McGurk', 'Cécité au changement', 'Proprioception'] }
    ] },

    { id: 'philo', name: 'Philosophie', color: '#4a4a16', weight: 1, subs: [
      { id: 'antiquite', name: 'Antiquité', q: ['philosophe grec', 'philosophie antique', 'stoïcisme'], seeds: ['Socrate', 'Platon', 'Allégorie de la caverne', 'Aristote', 'Stoïcisme', 'Épicurisme', 'Diogène de Sinope', 'Héraclite', 'Paradoxes de Zénon', 'Marc Aurèle', 'Sénèque', 'Épictète', 'Pyrrhon', 'Cynisme'] },
      { id: 'esthetique', name: 'Esthétique & art', q: ['esthétique philosophie', "philosophie de l'art"], seeds: ['Esthétique', 'Mimèsis', 'Sublime (philosophie)', 'La Naissance de la tragédie', 'Apollinien et dionysiaque', 'Beau', "L'Œuvre d'art à l'époque de sa reproductibilité technique", 'Poétique (Aristote)', 'Catharsis'] },
      { id: 'modernes', name: 'Philosophes modernes', q: ['philosophe des Lumières', 'philosophe allemand'], seeds: ['René Descartes', 'Baruch Spinoza', 'Blaise Pascal', 'Emmanuel Kant', 'Friedrich Nietzsche', 'Arthur Schopenhauer', 'Søren Kierkegaard', 'Michel de Montaigne', 'Jean-Jacques Rousseau', 'David Hume', 'Voltaire'] },
      { id: 'xxe', name: 'XXᵉ siècle', q: ['existentialisme', 'phénoménologie philosophe', 'philosophe français'], seeds: ['Jean-Paul Sartre', 'Albert Camus', 'Le Mythe de Sisyphe', 'Simone de Beauvoir', 'Simone Weil', 'Hannah Arendt', 'Ludwig Wittgenstein', 'Michel Foucault', 'Maurice Merleau-Ponty', 'Phénoménologie (philosophie)', 'Existentialisme', 'Henri Bergson'] },
      { id: 'pensee', name: 'Expériences de pensée', q: ['expérience de pensée', 'paradoxe logique'], seeds: ['Bateau de Thésée', 'Dilemme du tramway', 'Chambre chinoise', 'Cerveau dans une cuve', 'Pari de Pascal', 'Âne de Buridan', "Rasoir d'Ockham", 'Paradoxe du menteur', 'Paradoxe sorite', "Voile d'ignorance", 'Machine à expérience'] }
    ] },

    { id: 'histoire', name: 'Histoire', color: '#5e4114', weight: 1, subs: [
      { id: 'antiquite', name: 'Antiquité', q: ['Antiquité civilisation', 'Égypte antique', 'Rome antique'], seeds: ["Bibliothèque d'Alexandrie", 'Pompéi', 'Jules César', 'Cléopâtre VII', 'Code de Hammurabi', 'Armée de terre cuite', "Machine d'Anticythère", 'Pierre de Rosette', 'Colisée', 'Pyramide de Khéops', 'Phénicie'] },
      { id: 'medieval', name: 'Moyen Âge & Renaissance', q: ['Moyen Âge', 'Renaissance italienne', 'croisade'], seeds: ['Peste noire', 'Croisades', 'Ordre du Temple', 'Johannes Gutenberg', 'Léonard de Vinci', 'Renaissance', 'Guerre de Cent Ans', "Jeanne d'Arc", 'Famille de Médicis', 'Tapisserie de Bayeux', 'Cathédrale Notre-Dame de Paris', 'Vikings'] },
      { id: 'moderne', name: 'Époque moderne', q: ['XVIIe siècle', 'Révolution française', "Siècle d'or néerlandais"], seeds: ['Révolution française', 'Louis XIV', 'Château de Versailles', 'Napoléon Ier', 'Lumières (philosophie)', 'Encyclopédie ou Dictionnaire raisonné des sciences, des arts et des métiers', "Siècle d'or néerlandais", 'Tulipomanie', 'Compagnie néerlandaise des Indes orientales', 'Affaire des poisons', 'Révolution industrielle'] },
      { id: 'xxe', name: 'XXᵉ siècle', q: ['Première Guerre mondiale', 'Guerre froide', 'Années folles'], seeds: ['Première Guerre mondiale', 'Trêve de Noël', 'Seconde Guerre mondiale', 'Guerre froide', "Course à l'espace", 'Chute du mur de Berlin', 'Années folles', 'Krach de 1929', 'Mai 68'] },
      { id: 'insolite', name: 'Histoire insolite', q: ['canular historique', 'événement insolite', 'légende urbaine'], seeds: ['Guerre des émeus', 'Épidémie de danse de 1518', 'Inondation de mélasse de Boston', 'Hiroo Onoda', 'Grande Puanteur', 'Guerre du seau', 'Bataille de Karánsebes', 'La Guerre des mondes (radio)', "Rumeur d'Orléans"] }
    ] },

    { id: 'sciences', name: 'Sciences & cosmos', color: '#0f437a', weight: 1, subs: [
      { id: 'espace', name: 'Espace', q: ['astronomie', 'exploration spatiale', 'astrophysique'], seeds: ['Trou noir', 'Voie lactée', 'Big Bang', 'Exoplanète', 'Programme Apollo', 'Voyager 1', 'Voyager Golden Record', 'Matière noire', 'Paradoxe de Fermi', 'Lune', 'Étoile à neutrons', 'Télescope spatial James-Webb'] },
      { id: 'physique', name: 'Physique', q: ['physique quantique', 'relativité physique', 'phénomène physique'], seeds: ['Relativité restreinte', 'Mécanique quantique', 'Chat de Schrödinger', 'Entropie', 'Lumière', 'Son (physique)', 'Résonance', 'Effet Doppler', 'Supraconductivité', 'Zéro absolu', 'Arc-en-ciel'] },
      { id: 'vivant', name: 'Le vivant', q: ['comportement animal', 'biologie évolution', 'espèce animale'], seeds: ['Évolution (biologie)', 'Acide désoxyribonucléique', 'Tardigrade', 'Microbiote intestinal', 'Poulpe commun', 'Corvidae', 'Mitochondrie', 'Mycorhize', 'Bioluminescence', 'Turritopsis dohrnii', "Chant d'oiseau", 'Écholocation'] },
      { id: 'inventions', name: 'Inventions & découvertes', q: ['découverte scientifique', 'histoire des inventions', 'sérendipité'], seeds: ['Pénicilline', 'Rayon X', 'Machine à vapeur', 'Transistor', 'Internet', 'Vaccin', 'Sérendipité', 'Marie Curie', 'Isaac Newton', 'Ada Lovelace', 'Alan Turing', 'Nikola Tesla'] },
      { id: 'terre', name: 'Planète Terre', q: ['géologie', 'phénomène météorologique', 'volcanisme'], seeds: ['Tectonique des plaques', 'Volcan', 'Aurore polaire', 'Fosse des Mariannes', 'Éruption du Krakatoa en 1883', 'Supervolcan', 'Cyclone tropical', 'Glaciation', 'Polder', 'Plan Delta'] }
    ] },

    { id: 'mythes', name: 'Mythes & légendes', color: '#0f4d3c', weight: 1, subs: [
      { id: 'grecs', name: 'Mythologie grecque', q: ['mythologie grecque', 'héros grec mythologie'], seeds: ['Orphée', 'Prométhée', 'Sisyphe', 'Dionysos', 'Muses', 'Odyssée', 'Iliade', 'Œdipe', 'Médée', 'Pandore', 'Narcisse (mythologie)', 'Labyrinthe (mythologie)'] },
      { id: 'nordiques', name: 'Mythes nordiques', q: ['mythologie nordique', 'mythologie germanique'], seeds: ['Mythologie nordique', 'Yggdrasil', 'Ragnarök', 'Odin', 'Loki', 'Valkyrie', 'Chanson des Nibelungen', 'Edda poétique', 'Thor', 'Fenrir'] },
      { id: 'legendes', name: 'Légendes & figures', q: ['légende médiévale', 'créature légendaire', 'mythe littéraire'], seeds: ['Légende arthurienne', 'Graal', 'Faust', 'Don Juan', 'Golem', 'Vampire', 'Loup-garou', 'Hollandais volant', 'Merlin', 'Tristan et Iseut', 'Loreleï', 'Le Joueur de flûte de Hamelin'] },
      { id: 'monde', name: 'Mythes du monde', q: ['mythologie égyptienne', 'mythologie japonaise', 'mythologie celtique'], seeds: ['Mythologie égyptienne', 'Épopée de Gilgamesh', 'Mythologie japonaise', 'Yōkai', 'Mythologie celtique', 'Kitsune', 'Amaterasu', 'Mythologie aztèque', 'Anansi', 'Mahabharata'] }
    ] },

    { id: 'langues', name: 'Langues & mots', color: '#5a2346', weight: 1, subs: [
      { id: 'mots', name: 'Vie des mots', q: ['étymologie mot français', 'emprunt lexical', 'lexicologie'], seeds: ['Étymologie', 'Emprunt lexical', 'Faux-ami', 'Mot-valise', 'Néologisme', 'Argot', 'Verlan', 'Doublet (linguistique)', 'Contrepèterie', 'Hapax', 'Antonomase', 'Éponymie'] },
      { id: 'langues', name: 'Langues du monde', q: ['famille de langues', 'langue construite', 'langue isolée'], seeds: ['Langues indo-européennes', 'Néerlandais', 'Français', 'Espéranto', 'Langue sifflée', 'Langue des signes', 'Basque', 'Langue construite', 'Cunéiforme', 'Latin', 'Italien', 'Allemand'] },
      { id: 'linguistique', name: 'Linguistique', q: ['linguistique', 'phonétique', 'sociolinguistique'], seeds: ['Hypothèse Sapir-Whorf', 'Phonétique', 'Alphabet phonétique international', 'Prosodie', 'Pidgin', 'Créole', 'Grammaire universelle', 'Accent tonique', 'Diction', 'Écriture'] }
    ] },

    { id: 'arts', name: 'Arts visuels & dessin', color: '#8a2d12', weight: 1, subs: [
      { id: 'peinture', name: 'Peinture', q: ['peintre baroque', 'mouvement pictural', 'tableau célèbre'], seeds: ['Clair-obscur', 'Le Caravage', 'Rembrandt', 'Johannes Vermeer', 'La Jeune Fille à la perle', 'Impressionnisme', 'Claude Monet', 'Vincent van Gogh', 'La Ronde de nuit', 'Diego Vélasquez', 'Les Ménines', 'Jérôme Bosch'] },
      { id: 'dessin', name: 'Dessin & illustration', q: ['dessinateur illustrateur', 'technique de dessin', 'bande dessinée'], seeds: ['Dessin', 'Croquis', 'Andrew Loomis', 'Hokusai', 'La Grande Vague de Kanagawa', 'Ukiyo-e', 'Jean Giraud', 'Bande dessinée', 'Albrecht Dürer', 'Perspective (représentation)', 'Anatomie artistique', 'Gustave Doré'] },
      { id: 'couleur', name: 'Couleur & perception', q: ['couleur pigment', 'perception des couleurs', "illusion d'optique"], seeds: ['Couleur', 'Cercle chromatique', 'Bleu outremer', 'Pigment', "Illusion d'optique", 'Contraste simultané', 'Traité des couleurs', 'Bleu de Prusse', 'Pourpre de Tyr', "Nombre d'or"] },
      { id: 'mouvements', name: 'Mouvements artistiques', q: ['mouvement artistique', 'avant-garde artistique'], seeds: ['Bauhaus', 'Art nouveau', 'Surréalisme', 'Cubisme', 'De Stijl', 'Piet Mondrian', 'M. C. Escher', 'Pop art', 'Expressionnisme', 'Dada'] }
    ] },

    { id: 'corps', name: 'Corps & mouvement', color: '#2f5418', weight: 1, subs: [
      { id: 'effort', name: "Physiologie de l'effort", q: ['physiologie musculaire', 'entraînement sportif', 'force musculaire'], seeds: ['Muscle squelettique', 'Hypertrophie musculaire', 'Force athlétique', 'Haltérophilie', 'Courbature', 'Surcompensation', 'VO2 max', 'Fibre musculaire'] },
      { id: 'souffle', name: 'Souffle & posture', q: ['respiration physiologie', 'posture corps'], seeds: ['Respiration (physiologie)', 'Diaphragme (anatomie)', 'Poumon', 'Posture', 'Colonne vertébrale', 'Apnée', 'Manœuvre de Valsalva'] },
      { id: 'sommeil', name: 'Sommeil & récupération', q: ['sommeil physiologie', 'rythme circadien'], seeds: ['Sommeil', 'Rythme circadien', 'Sieste', 'Mélatonine', 'Sommeil paradoxal', 'Caféine'] }
    ] },

    { id: 'pop', name: 'Jeux vidéo, manga & SF', color: '#6a1e74', weight: 1, subs: [
      { id: 'jeux', name: 'Histoire du jeu vidéo', q: ['jeu vidéo histoire', 'concepteur de jeux vidéo', 'console de jeux vidéo'], seeds: ['Histoire du jeu vidéo', 'Pong', 'Super Mario Bros.', 'The Legend of Zelda', 'Tetris', 'Krach du jeu vidéo de 1983', 'Shigeru Miyamoto', 'Hideo Kojima', 'FromSoftware', 'Dark Souls', 'Elden Ring', 'Minecraft'] },
      { id: 'manga', name: 'Manga & animation', q: ['manga seinen', "studio d'animation japonais", 'mangaka'], seeds: ['Manga', 'Osamu Tezuka', 'Studio Ghibli', 'Hayao Miyazaki', 'Akira (manga)', 'Berserk (manga)', 'Kentarō Miura', 'Seinen', 'Shōnen', 'Anime', 'Satoshi Kon'] },
      { id: 'creation', name: 'Coulisses de création', q: ['game design', 'musique de jeu vidéo', 'level design'], seeds: ['Game design', 'Level design', 'Musique de jeu vidéo', 'Kōji Kondō', 'Nobuo Uematsu', 'Moteur de jeu', 'Speedrun', 'Easter egg (média)', 'Jeu vidéo indépendant'] },
      { id: 'sf', name: 'Science-fiction & cyberpunk', q: ['roman de science-fiction', 'cyberpunk', 'dystopie'], seeds: ['Cyberpunk', 'Neuromancien', 'Blade Runner', 'Philip K. Dick', 'William Gibson', 'Ghost in the Shell', 'Dystopie', 'Isaac Asimov', 'Trois lois de la robotique', 'Dune (roman)'] }
    ] },

    { id: 'design', name: 'Mode & design', color: '#33363b', weight: 1, subs: [
      { id: 'mode', name: 'Histoire de la mode', q: ['histoire du costume', 'vêtement histoire', 'mode vestimentaire'], seeds: ['Haute couture', 'Coco Chanel', 'Christian Dior', 'New Look (mode)', 'Yves Saint Laurent', 'Vêtement de travail', 'Jean (pantalon)', 'Bleu de travail', 'Trench-coat', 'Kimono', 'Cravate', 'Costume (vêtement)'] },
      { id: 'createurs', name: 'Créateurs', q: ['styliste japonais', 'créateur de mode', 'maison de couture'], seeds: ['Yohji Yamamoto', 'Rei Kawakubo', 'Comme des Garçons', 'Issey Miyake', 'Martin Margiela', 'Jil Sander', 'Helmut Lang', 'Raf Simons', 'Dries Van Noten', 'Christophe Lemaire'] },
      { id: 'objets', name: 'Design & objets', q: ['design industriel', 'typographie', 'designer'], seeds: ['Design industriel', 'Dieter Rams', 'Typographie', 'Helvetica', 'Bauhaus', 'Minimalisme', 'Charles et Ray Eames', 'Le Corbusier', 'Gerrit Rietveld', 'Chaise rouge et bleue'] }
    ] }
  ];
})(typeof self !== 'undefined' ? self : globalThis);
