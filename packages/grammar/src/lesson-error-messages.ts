type Args = Readonly<Record<string, unknown>>;
type Language = "en" | "fr";
type Text = string | ((args: Args) => string);

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (values: unknown) => (Array.isArray(values) ? values.join(", ") : String(values));

const places: Record<string, Record<Language, string>> = {
	page: { en: "a page", fr: "une page" },
	item: { en: 'a "::" item', fr: "un élément « :: »" },
	heading: { en: "a heading", fr: "un titre" },
	image: { en: "an image", fr: "une image" },
	"hotspot.spot": { en: 'a spot of a "hotspot" block', fr: "une zone d’un bloc « hotspot »" },
};
const owner = {
	en: (type: unknown) =>
		places[String(type)]?.en ?? `${/^[aeiou]/.test(String(type)) ? "an" : "a"} "${type}" block`,
	fr: (type: unknown) => places[String(type)]?.fr ?? `un bloc « ${type} »`,
};

const subjects: Record<string, Record<Language, string>> = {
	source: { en: "a file path or an address", fr: "le chemin d’un fichier ou une adresse" },
	url: { en: "an https:// address", fr: "une adresse https://" },
	link: {
		en: "a link, such as [Read the guide](https://example.org)",
		fr: "un lien, comme [Lire le guide](https://example.org)",
	},
	title: { en: "the question or title", fr: "la question ou le titre" },
};
const blockSubject = (subject: unknown, language: Language) =>
	(subjects[String(subject)] ?? subjects.title)[language];

const units: Record<string, Record<Language, [one: string, many: string]>> = {
	option: { en: ["option", "options"], fr: ["option", "options"] },
	pair: { en: ["pair", "pairs"], fr: ["paire", "paires"] },
	image: { en: ["image", "images"], fr: ["image", "images"] },
	spot: { en: ["spot", "spots"], fr: ["zone", "zones"] },
	task: { en: ["task", "tasks"], fr: ["tâche", "tâches"] },
	table: { en: ["table", "tables"], fr: ["tableau", "tableaux"] },
	back: { en: ['"::: back"', '"::: back"'], fr: ["« ::: back »", "« ::: back »"] },
	item: { en: ['"::" item', '"::" items'], fr: ["élément « :: »", "éléments « :: »"] },
};
const amount = (count: unknown, child: unknown, language: Language) =>
	`${count} ${(units[String(child)] ?? units.item)[language][Number(count) > 1 ? 1 : 0]}`;

const selfCheckFields: Record<string, Record<Language, string>> = {
	task: { en: "the task", fr: "la consigne" },
	model: { en: "the model answer", fr: "la réponse modèle" },
	label: { en: "each criterion", fr: "chaque critère" },
	missed: { en: 'each hint ("missed:")', fr: "chaque indice (« missed: »)" },
	evidence: { en: 'each "evidence:" text', fr: "chaque texte « evidence: »" },
};
const selfCheckField = (field: unknown, language: Language) =>
	(selfCheckFields[String(field)] ?? selfCheckFields.model)[language];

const acceptedValues = (expected: Args, language: Language) => {
	const { allowed, expects, min, above, max } = expected;
	const fr = language === "fr";
	if (allowed)
		return fr
			? `Utilisez l’une de celles-ci : ${list(allowed)}.`
			: `Use one of these: ${list(allowed)}.`;
	if (expects === "boolean") return fr ? "Utilisez true ou false." : "Use true or false.";
	if (expects !== "integer" && expects !== "number")
		return fr ? "Vérifiez le format attendu." : "Check the format it needs.";
	const number = fr
		? `Utilisez un nombre${expects === "integer" ? " entier" : ""}`
		: `Use a ${expects === "integer" ? "whole " : ""}number`;
	if (above !== undefined)
		return fr
			? `${number} plus grand que ${above}${max === undefined ? "" : `, jusqu’à ${max}`}.`
			: `${number} greater than ${above}${max === undefined ? "" : `, up to ${max}`}.`;
	if (max === undefined) return fr ? `${number}, au moins ${min}.` : `${number}, at least ${min}.`;
	return fr ? `${number} de ${min} à ${max}.` : `${number} from ${min} to ${max}.`;
};

const answerProblems: Record<string, Record<Language, Text>> = {
	"nonempty-response": {
		en: "An entry of this block is empty. Write its text, or remove it.",
		fr: "Une entrée de ce bloc est vide. Écrivez son texte, ou retirez-la.",
	},
	"dont-know-single-only": {
		en: 'Remove "dontKnow". It only works when the options use ( ), for one right answer.',
		fr: "Retirez « dontKnow ». Ce réglage ne fonctionne que si les options utilisent ( ), pour une seule bonne réponse.",
	},
	"private-single-only": {
		en: 'Remove "private". It only works when the options use ( ), for one right answer.',
		fr: "Retirez « private ». Ce réglage ne fonctionne que si les options utilisent ( ), pour une seule bonne réponse.",
	},
	"at-most-one-correct": {
		en: ({ count }) =>
			`${count} options are marked right with (x). Keep one, or use [ ] and [x] on every option if several answers are right.`,
		fr: ({ count }) =>
			`${count} options sont marquées comme bonnes avec (x). Gardez-en une, ou utilisez [ ] et [x] pour toutes les options si plusieurs réponses sont bonnes.`,
	},
	"nonempty-answer": {
		en: 'Write the matching answer after "->".',
		fr: "Écrivez la réponse correspondante après « -> ».",
	},
	"at-least-two-steps": {
		en: "Write at least 2 steps to put in order, as a numbered list.",
		fr: "Écrivez au moins 2 étapes à mettre en ordre, dans une liste numérotée.",
	},
	"scale-or-labels": {
		en: 'Use the "scale" setting or a numbered list of labels, not both.',
		fr: "Utilisez le réglage « scale » ou une liste numérotée d’étiquettes, pas les deux.",
	},
	"scale-label-count": {
		en: ({ count }) =>
			`Write 2 to 10 labels for the scale, as a numbered list. This one has ${count}.`,
		fr: ({ count }) =>
			`Écrivez de 2 à 10 étiquettes pour l’échelle, dans une liste numérotée. Ici, il y en a ${count}.`,
	},
	"flat-scale": {
		en: "The labels of a scale can’t contain a nested list. Put every label at the same level.",
		fr: "Les étiquettes d’une échelle ne peuvent pas contenir de liste imbriquée. Mettez-les toutes au même niveau.",
	},
	"flat-statements": {
		en: "A statement can’t contain a nested list. Put every statement at the same level.",
		fr: "Un énoncé ne peut pas contenir de liste imbriquée. Mettez tous les énoncés au même niveau.",
	},
	"matrix-statements-required": {
		en: 'Write at least one statement to rate after the scale, such as "- Statement".',
		fr: "Écrivez au moins un énoncé à évaluer après l’échelle, comme « - Énoncé ».",
	},
	"scale-before-statements": {
		en: "Put the numbered scale before the statements.",
		fr: "Placez l’échelle numérotée avant les énoncés.",
	},
	"category-entries-required": {
		en: 'Write at least one entry in this category, such as "- Entry".',
		fr: "Écrivez au moins une entrée dans cette catégorie, comme « - Entrée ».",
	},
	"flat-category": {
		en: "The entries of a category can’t contain a nested list. Put every entry at the same level.",
		fr: "Les entrées d’une catégorie ne peuvent pas contenir de liste imbriquée. Mettez-les toutes au même niveau.",
	},
	"blanks-required": {
		en: "Add at least one blank to the text, such as {answer} or ____.",
		fr: "Ajoutez au moins un blanc au texte, comme {réponse} ou ____.",
	},
	"dropdown-marked-answer-and-distinct-choices": {
		en: "Give each dropdown blank at least 2 different choices, and a star on the right one, such as {red|*blue}.",
		fr: "Donnez à chaque liste déroulante au moins 2 choix différents, avec une étoile devant la bonne réponse, comme {rouge|*bleu}.",
	},
	"word-bank-answers-and-counts": {
		en: 'Write the answer in each blank, such as {answer}, and list it in "bank:" as many times as the blanks use it.',
		fr: "Écrivez la réponse dans chaque blanc, comme {réponse}, et inscrivez-la dans « bank: » autant de fois que les blancs l’utilisent.",
	},
	"reveal-needs-answer": {
		en: "Write the answer in this blank, such as {answer}. Open blanks (____) don’t work with feedbackMode=reveal.",
		fr: "Écrivez la réponse dans ce blanc, comme {réponse}. Les blancs ouverts (____) ne fonctionnent pas avec feedbackMode=reveal.",
	},
	"image-before-spots": {
		en: "Put the image before the list of spots.",
		fr: "Placez l’image avant la liste des zones.",
	},
	"at-least-one-correct-spot": {
		en: 'Mark at least one spot as right by adding "correct" to its braces.',
		fr: "Marquez au moins une zone comme bonne en ajoutant « correct » dans ses accolades.",
	},
	"shape-fields-required": {
		en: ({ shape, required }) => `A "${shape}" spot needs these settings: ${list(required)}.`,
		fr: ({ shape, required }) =>
			`Une zone « ${shape} » a besoin de ces réglages : ${list(required)}.`,
	},
	"shape-fields-only": {
		en: ({ shape }) =>
			`This spot has a setting that the "${shape}" shape doesn’t use. Remove it, or change "shape".`,
		fr: ({ shape }) =>
			`Cette zone a un réglage que la forme « ${shape} » n’utilise pas. Retirez-le, ou changez « shape ».`,
	},
	"group-questions-required": {
		en: "Add at least one question to this group.",
		fr: "Ajoutez au moins une question à ce groupe.",
	},
	"group-assessments-or-prose": {
		en: "This block can’t go inside a group of questions. Move it out.",
		fr: "Ce bloc ne peut pas aller dans un groupe de questions. Déplacez-le hors du groupe.",
	},
	"if-then-required": {
		en: 'Start the rule with one "if:" line, and give it at least one "then:" line.',
		fr: "Commencez la règle par une seule ligne « if: » et donnez-lui au moins une ligne « then: ».",
	},
	"valid-action-required": {
		en: 'Studio can’t read this action. Write one such as "then: show @name".',
		fr: "Studio ne peut pas lire cette action. Écrivez-en une comme « then: show @nom ».",
	},
	"conditions-before-actions": {
		en: 'Put every condition before the first "then:" line.',
		fr: "Placez toutes les conditions avant la première ligne « then: ».",
	},
	"one-condition-operator": {
		en: 'Use only "and:" or only "or:" in one rule.',
		fr: "Utilisez seulement « and: » ou seulement « or: » dans une même règle.",
	},
	"valid-condition-required": {
		en: 'Studio can’t read this condition. Write one such as "@name.isCompleted is true".',
		fr: "Studio ne peut pas lire cette condition. Écrivez-en une comme « @nom.isCompleted is true ».",
	},
};
const answerProblem = (args: Args, language: Language) => {
	const text = answerProblems[String(args.rule)]?.[language];
	if (text) return typeof text === "function" ? text(args) : text;
	return language === "fr"
		? "Vérifiez les réponses de cette question."
		: "Check the answers of this question.";
};

const messages = {
	"unknown-type": {
		en: ({ type, suggestion }) =>
			`There is no "${type}" block. ${suggestion ? `Use "${suggestion}".` : 'Check the spelling of the name after ":::".'}`,
		fr: ({ type, suggestion }) =>
			`Il n’existe pas de bloc « ${type} ». ${suggestion ? `Utilisez « ${suggestion} ».` : "Vérifiez l’orthographe du nom après « ::: »."}`,
	},
	"unknown-setting": {
		en: ({ type, name, suggestion }) => {
			if (!name)
				return `${capital(owner.en(type))} doesn’t have the setting in these braces. Check its spelling, or take the text out of the braces.`;
			return `${capital(owner.en(type))} has no "${name}" setting. ${suggestion ? `Use "${suggestion}".` : "Check the spelling, or remove the setting."}`;
		},
		fr: ({ type, name, suggestion }) => {
			if (!name)
				return `${capital(owner.fr(type))} n’a pas le réglage écrit entre ces accolades. Vérifiez l’orthographe, ou sortez le texte des accolades.`;
			return `${capital(owner.fr(type))} n’a pas de réglage « ${name} ». ${suggestion ? `Utilisez « ${suggestion} ».` : "Vérifiez l’orthographe ou retirez le réglage."}`;
		},
	},
	"bad-setting-value": {
		en: ({ name, rule, ...expected }) => {
			if (rule === "after-start") return 'Set "end" to a later time than "start".';
			if (rule === "no-quotes") return `Remove the quotation marks around the value of "${name}".`;
			return `The "${name}" setting doesn’t accept this value. ${acceptedValues(expected, "en")}`;
		},
		fr: ({ name, rule, ...expected }) => {
			if (rule === "after-start") return "Donnez à « end » un temps plus tardif que « start ».";
			if (rule === "no-quotes") return `Retirez les guillemets autour de la valeur de « ${name} ».`;
			return `Le réglage « ${name} » n’accepte pas cette valeur. ${acceptedValues(expected, "fr")}`;
		},
	},
	"unclosed-block": {
		en: 'The "{type}" block that starts here is not closed. Add a line with ":::" at its end.',
		fr: "Le bloc « {type} » qui commence ici n’est pas fermé. Ajoutez une ligne « ::: » à la fin.",
	},
	"stray-closer": {
		en: 'This ":::" doesn’t close any block. Remove it, or add the missing first line of the block above it.',
		fr: "Ce « ::: » ne ferme aucun bloc. Retirez-le, ou ajoutez au-dessus la première ligne du bloc qui manque.",
	},
	"stray-item": {
		en: 'This "::" line isn’t inside a block that takes items, such as an accordion or tabs. Move it into one, or remove "::".',
		fr: "Cette ligne « :: » n’est pas dans un bloc qui contient des éléments, comme un accordéon ou des onglets. Déplacez-la dans un de ces blocs, ou retirez « :: ».",
	},
	"content-before-page": {
		en: 'This content comes before the first page. Add a page title above it, such as "# Page title".',
		fr: "Ce contenu précède la première page. Ajoutez un titre de page au-dessus, comme « # Titre de la page ».",
	},
	"item-before-close": {
		en: 'Close the "{type}" block that starts here with ":::" before the next "::" line.',
		fr: "Fermez avec « ::: » le bloc « {type} » qui commence ici, avant la prochaine ligne « :: ».",
	},
	"mixed-option-markers": {
		en: "Use the same marker for every option: ( ) when one answer is right, or [ ] when several can be.",
		fr: "Utilisez le même marqueur pour toutes les options : ( ) si une seule réponse est bonne, ou [ ] si plusieurs peuvent l’être.",
	},
	"conflicting-glossary-definitions": {
		en: '"{term}" already has a different definition at {firstPath}:{firstLine}. Keep one definition and write [{term}]{} everywhere else.',
		fr: "« {term} » a déjà une définition différente à {firstPath}:{firstLine}. Gardez une seule définition et écrivez [{term}]{} partout ailleurs.",
	},
	"grammar-3": {
		en: "This lesson uses the old lesson format (grammar 3), which this version of Studio doesn’t read. To open or export this course, use the version of Studio it was made with.",
		fr: "Cette leçon utilise l’ancien format de leçon (grammaire 3), que cette version de Studio ne lit pas. Pour ouvrir ou exporter ce cours, utilisez la version de Studio avec laquelle il a été créé.",
	},
	"detached-option-feedback": {
		en: 'This feedback isn’t in the right place. Write "feedback:" on the line after its option, and "correct:" or "incorrect:" before the first option.',
		fr: "Cette rétroaction n’est pas au bon endroit. Écrivez « feedback: » sur la ligne qui suit l’option, et « correct: » ou « incorrect: » avant la première option.",
	},
	"duplicate-option-feedback": {
		en: 'This option already has feedback. Keep one "feedback:" line for each option.',
		fr: "Cette option a déjà une rétroaction. Gardez une seule ligne « feedback: » par option.",
	},
	"nested-order-list": {
		en: "The steps of an ordering question can’t contain a nested list. Put every step at the same level.",
		fr: "Les étapes d’une question d’ordre ne peuvent pas contenir de liste imbriquée. Mettez toutes les étapes au même niveau.",
	},
	"heading-level-clamped": {
		en: "The heading level exceeds the supported range.",
		fr: "Le niveau du titre dépasse les niveaux pris en charge.",
	},
	"part-colon-spacing": {
		en: 'Remove the space before the colon. Write "{name}:".',
		fr: "Retirez l’espace avant les deux-points. Écrivez « {name}: ».",
	},
	"missing-part": {
		en: 'Add a line that starts with "{name}:" to this activity.',
		fr: "Ajoutez à cette activité une ligne qui commence par « {name}: ».",
	},
	"empty-part": {
		en: 'Write a text after "{name}:".',
		fr: "Écrivez un texte après « {name}: ».",
	},
	"duplicate-part": {
		en: 'Keep only one "{name}:" line here.',
		fr: "Gardez ici une seule ligne « {name}: ».",
	},
	"model-after-criterion": {
		en: 'Move "model:" above the first criterion.',
		fr: "Déplacez « model: » au-dessus du premier critère.",
	},
	"self-check-in-group": {
		en: "A self-check can’t go inside a group of questions. Move it out of the group.",
		fr: "Une autoévaluation ne peut pas aller dans un groupe de questions. Sortez-la du groupe.",
	},
	"evidence-not-once": {
		en: 'The "evidence:" text must appear exactly once in the "model:" text. Copy it word for word from there.',
		fr: "Le texte « evidence: » doit apparaître une seule fois dans le texte « model: ». Copiez-le mot pour mot.",
	},
	"practice-title-too-long": {
		en: "Keep the title to {max} characters or fewer.",
		fr: "Limitez le titre à {max} caractères.",
	},
	"practice-question-too-long": {
		en: "Keep the question to {max} characters or fewer.",
		fr: "Limitez la question à {max} caractères.",
	},
	"practice-answer-too-long": {
		en: "Keep the answer to {max} characters or fewer.",
		fr: "Limitez la réponse à {max} caractères.",
	},
	"practice-right-answer-too-long": {
		en: "Keep the right answer to {max} characters or fewer.",
		fr: "Limitez la bonne réponse à {max} caractères.",
	},
	"practice-misconception-too-long": {
		en: "Keep the mistaken idea label to {max} characters or fewer.",
		fr: "Limitez le libellé de l’idée fausse à {max} caractères.",
	},
	"practice-option-too-long": {
		en: "Keep the wrong option to {max} characters or fewer.",
		fr: "Limitez la mauvaise réponse à {max} caractères.",
	},
	"write-distractors-invalid": {
		en: "Studio can’t use the content of this activity. Check the question, the answer and the items.",
		fr: "Studio ne peut pas utiliser le contenu de cette activité. Vérifiez la question, la réponse et les éléments.",
	},
	"write-distractors-duplicate-label": {
		en: "Give each mistaken idea a distinct label.",
		fr: "Donnez un libellé distinct à chaque idée fausse.",
	},
	"write-distractors-author-right": {
		en: "This wrong option matches the right answer. Review it.",
		fr: "Cette mauvaise réponse correspond à la bonne réponse. Revoyez-la.",
	},
	"write-distractors-unsupported-runtime": {
		en: "Write distractors can’t be published yet.",
		fr: "La rédaction de mauvaises réponses ne peut pas encore être publiée.",
	},
	"highlight-chunk-too-long": {
		en: "Keep each passage to {max} characters or fewer.",
		fr: "Limitez chaque passage à {max} caractères.",
	},
	"highlight-note-too-long": {
		en: "Keep each explanation to {max} characters or fewer.",
		fr: "Limitez chaque explication à {max} caractères.",
	},
	"highlight-chunk-whitespace": {
		en: "Remove whitespace at the start and end of this passage.",
		fr: "Retirez les espaces au début et à la fin de ce passage.",
	},
	"highlight-no-target": {
		en: "Mark at least one passage with key=true.",
		fr: "Marquez au moins un passage avec key=true.",
	},
	"highlight-invalid": {
		en: "Studio can’t use the content of this activity. Check the passages and the explanations.",
		fr: "Studio ne peut pas utiliser le contenu de cette activité. Vérifiez les passages et les explications.",
	},
	"highlight-native-pdf-unsupported": {
		en: "Highlight is not supported in native PDF export. Use your browser's Print or Save as PDF.",
		fr: "Le surlignage n’est pas pris en charge dans l’export PDF natif. Utilisez Imprimer ou Enregistrer au format PDF dans votre navigateur.",
	},
	"retrieval-sheet-invalid": {
		en: "Studio can’t use the content of this activity. Check the title, the questions and the answers.",
		fr: "Studio ne peut pas utiliser le contenu de cette activité. Vérifiez le titre, les questions et les réponses.",
	},
	"self-check-invalid": {
		en: ({ field, max }) =>
			max === undefined
				? "Studio can’t use the content of this self-check. Check the task, the model answer and the criteria."
				: `Keep ${selfCheckField(field, "en")} to ${max} characters or fewer.`,
		fr: ({ field, max }) =>
			max === undefined
				? "Studio ne peut pas utiliser le contenu de cette autoévaluation. Vérifiez la consigne, la réponse modèle et les critères."
				: `Limitez ${selfCheckField(field, "fr")} à ${max} caractères.`,
	},
	"blank-answer-glossary-term": {
		en: "A blank’s answer can’t contain a glossary term. Write the plain term in the answer, such as PPE instead of [PPE]{}, and put the glossary term elsewhere in the sentence.",
		fr: "La réponse d’un blanc à remplir ne peut pas contenir un terme du glossaire. Écrivez le terme simple dans la réponse, par exemple EPI au lieu de [EPI]{}, et placez le terme du glossaire ailleurs dans la phrase.",
	},
	"private-choice-practice-only": {
		en: "A private choice must be optional, unscored, outside assessment groups and without a gate.",
		fr: "Un choix privé doit être facultatif, sans score, hors des groupes d’évaluations et sans condition de progression.",
	},
	"choice-invalid-attempts": {
		en: 'Set "attempts" to a whole number without quotes: 0 for no limit, or the number of tries allowed.',
		fr: "Donnez à « attempts » un nombre entier sans guillemets : 0 pour ne pas limiter les essais, ou le nombre d’essais permis.",
	},
	"practice-no-tracking": {
		en: 'Practice activities keep no result that a course can use. Remove the rule, condition, "required" or "deckGate" that depends on this activity or on a block that contains it.',
		fr: "Les activités de pratique ne gardent aucun résultat que le cours peut utiliser. Retirez la règle, la condition, « required » ou « deckGate » qui dépend de cette activité ou d’un bloc qui la contient.",
	},
	"require-not-completable": {
		en: ({
			float,
			groupInsideBlock,
			downloadOnly,
			line,
			lines,
			name,
			type,
			targetPath,
			targetLine,
		}) =>
			list(lines)
				? `The rule on line ${line} requires @${name}, but more than one block on its page has that name (lines ${list(lines)}). The course uses the first one, which learners can’t complete, so the rule can’t work. Give each block its own name, and require the one that learners complete.`
				: float
					? `The rule on line ${line} can’t require @${name}, because Next can’t wait for a float. Name each activity in the float, and require those instead.`
					: groupInsideBlock
						? `The rule on line ${line} requires @${name}, a question group inside another block, so learners can’t go on. Require each question in the group instead, or move the group out of the block.`
						: downloadOnly
							? `Learners can’t complete @${name} (${type}, ${targetPath}:${targetLine}), because a free-response with "download" has no Submit button. Remove "download", or don’t require this block.`
							: `Learners can’t complete @${name} (${type}, ${targetPath}:${targetLine}), so a rule can’t require it. Require a question, a group of questions, a self-check, a checklist, a signature or cards with a back, or a block that contains one of these.`,
		fr: ({
			float,
			groupInsideBlock,
			downloadOnly,
			line,
			lines,
			name,
			type,
			targetPath,
			targetLine,
		}) =>
			list(lines)
				? `La règle de la ligne ${line} rend obligatoire @${name}, mais plusieurs blocs de la page portent ce nom (lignes ${list(lines)}). Le cours utilise le premier, que les apprenants ne peuvent pas terminer. La règle ne peut donc pas fonctionner. Donnez à chaque bloc un nom différent, et rendez obligatoire celui que les apprenants terminent.`
				: float
					? `La règle de la ligne ${line} ne peut pas rendre obligatoire @${name}, car le bouton Suivant ne peut pas attendre un bloc « float ». Donnez un nom à chaque activité de ce bloc, et rendez-les plutôt obligatoires.`
					: groupInsideBlock
						? `La règle de la ligne ${line} rend obligatoire @${name}, un groupe de questions placé dans un autre bloc : les apprenants ne pourraient pas continuer. Rendez plutôt obligatoire chaque question du groupe, ou sortez le groupe de ce bloc.`
						: downloadOnly
							? `Les apprenants ne peuvent pas terminer @${name} (${type}, ${targetPath}:${targetLine}), car une question free-response avec « download » n’a pas de bouton Soumettre. Retirez « download », ou n’exigez pas ce bloc.`
							: `Les apprenants ne peuvent pas terminer @${name} (${type}, ${targetPath}:${targetLine}). Une règle ne peut donc pas l’exiger. Exigez une question, un groupe de questions, une autoévaluation, une liste de vérification, une signature ou des cartes avec un verso, ou un bloc qui contient l’un de ces éléments.`,
	},
	"item-visibility": {
		en: ({ setting, name, line, type, action, holder }) => {
			const inside = type !== "categorize";
			const act =
				action === "require" ? "require" : action === "jumpToPage" ? "jump to" : "show or hide";
			if (type === "float") {
				const start = setting
					? `Studio can’t show or hide a float, so learners would see what "${setting}" on line ${line} is meant to hide.`
					: `The rule on line ${line} can’t ${act} @${name}, because it is a float.`;
				if (holder)
					return setting
						? `${start} Put the setting on the whole "${holder}" block that holds the float, or move the float out of that block.`
						: `${start} Name the whole "${holder}" block that holds the float, and use that name.`;
				if (action === "jumpToPage")
					return `${start} Name the image or a block inside the float, and use that name.`;
				const loose = 'each block inside the float, with loose text and headings in a "text" block';
				const heading =
					"put the float alone under a heading of a higher level than any heading in it";
				return setting
					? `${start} Put the setting on the image and on ${loose}. Or ${heading}, and put the setting on that heading.`
					: `${start} Name the image and ${loose}, and use those names. Or ${heading}, and name that heading.`;
			}
			return setting
				? `Studio can’t show or hide one part of a block, so learners would see what "${setting}" on line ${line} is meant to hide. Put the setting ${inside ? "on a block inside that part, or " : ""}on the whole "${type}" block.`
				: `The rule on line ${line} can’t ${act} @${name}, because it is one part of a block. Name ${inside ? "a block inside that part, or " : ""}the whole "${type}" block, and use that name.`;
		},
		fr: ({ setting, name, line, type, action, holder }) => {
			const inside = type !== "categorize";
			const act =
				action === "require"
					? "rendre obligatoire"
					: action === "jumpToPage"
						? "mener à"
						: "afficher ou masquer";
			if (type === "float") {
				const start = setting
					? `Studio ne peut pas afficher ou masquer un bloc « float ». Les apprenants verraient donc ce que « ${setting} », à la ligne ${line}, doit masquer.`
					: `La règle de la ligne ${line} ne peut pas ${act} @${name}, car c’est un bloc « float ».`;
				if (holder)
					return setting
						? `${start} Mettez ce réglage sur le bloc « ${holder} » entier qui contient le bloc « float », ou sortez le bloc « float » de ce bloc.`
						: `${start} Donnez un nom au bloc « ${holder} » entier qui contient le bloc « float », et utilisez ce nom.`;
				if (action === "jumpToPage")
					return `${start} Donnez un nom à l’image ou à un bloc placé dans le bloc « float », et utilisez ce nom.`;
				const loose =
					"placé dans le bloc « float », avec le texte libre et les titres dans un bloc « text »";
				const heading =
					"placez le bloc « float » seul sous un titre de niveau supérieur à tous les titres qu’il contient";
				return setting
					? `${start} Mettez ce réglage sur l’image et sur chaque bloc ${loose}. Ou ${heading}, et mettez le réglage sur ce titre.`
					: `${start} Donnez un nom à l’image et à chaque bloc ${loose}, et utilisez ces noms. Ou ${heading}, et donnez un nom à ce titre.`;
			}
			return setting
				? `Studio ne peut pas afficher ou masquer une seule partie d’un bloc. Les apprenants verraient donc ce que « ${setting} », à la ligne ${line}, doit masquer. Mettez ce réglage ${inside ? "sur un bloc placé dans cette partie, ou " : ""}sur le bloc « ${type} » entier.`
				: `La règle de la ligne ${line} ne peut pas ${act} @${name}, car c’est une seule partie d’un bloc. Donnez un nom ${inside ? "à un bloc placé dans cette partie, ou " : ""}au bloc « ${type} » entier, et utilisez ce nom.`;
		},
	},
	"unsupported-runtime": {
		en: "A private choice needs explicit single-answer selection and device-only storage.",
		fr: "Un choix privé nécessite une sélection explicite à réponse unique et un stockage sur l’appareil uniquement.",
	},
	"unknown-block-field": {
		en: ({ line, lines, name, field, type, fields }) => {
			if (list(lines))
				return `The condition on line ${line} reads @${name}, but more than one block on its page has that name (lines ${list(lines)}). The course reads the first one, which has no “${field}”, so the rule can’t work. Give each block its own name, and read the one that has “${field}”.`;
			const start = `The condition on line ${line} reads "${field}" from @${name}, but`;
			if (type === "group")
				return `${start} a question group has no fields that a condition can read. Use the questions in the group instead, for example "@name.isCompleted is true".`;
			if (type === "free-response" && !list(fields))
				return `${start} a free-response with "download" has no Submit button, so a condition can’t read it. Remove "download", or read another question.`;
			return list(fields)
				? `${start} ${owner.en(type)} has no field with that name. Use one of these: ${list(fields)}.`
				: `${start} ${owner.en(type)} has no fields that a condition can read. Use a question or another activity instead.`;
		},
		fr: ({ line, lines, name, field, type, fields }) => {
			if (list(lines))
				return `La condition de la ligne ${line} lit @${name}, mais plusieurs blocs de la page portent ce nom (lignes ${list(lines)}). Le cours lit le premier, qui n’a pas de champ « ${field} ». La règle ne peut donc pas fonctionner. Donnez à chaque bloc un nom différent, et lisez celui qui a « ${field} ».`;
			const start = `La condition de la ligne ${line} lit « ${field} » dans @${name}, mais`;
			if (type === "group")
				return `${start} un groupe de questions n’a aucun champ qu’une condition peut lire. Utilisez plutôt les questions du groupe, par exemple « @nom.isCompleted is true ».`;
			if (type === "free-response" && !list(fields))
				return `${start} une question free-response avec « download » n’a pas de bouton Soumettre. Une condition ne peut donc pas la lire. Retirez « download », ou lisez une autre question.`;
			return list(fields)
				? `${start} ${owner.fr(type)} n’a pas de champ de ce nom. Utilisez l’un de ceux-ci : ${list(fields)}.`
				: `${start} ${owner.fr(type)} n’a aucun champ qu’une condition peut lire. Utilisez plutôt une question ou une autre activité.`;
		},
	},
	"missing-subject": {
		en: ({ type, subject }) => {
			if (type === "page") return 'Write the page title after "#".';
			if (type === "heading") return "Write the text of this heading.";
			if (type === "item") return 'Write the text of this item after "::".';
			return `Write ${blockSubject(subject, "en")} after "::: ${type}".`;
		},
		fr: ({ type, subject }) => {
			if (type === "page") return "Écrivez le titre de la page après « # ».";
			if (type === "heading") return "Écrivez le texte de ce titre.";
			if (type === "item") return "Écrivez le texte de cet élément après « :: ».";
			return `Écrivez ${blockSubject(subject, "fr")} après « ::: ${type} ».`;
		},
	},
	"bad-subject": {
		en: ({ type, subject }) =>
			subject === "none"
				? `Remove the text after "::: ${type}". This block doesn’t take any.`
				: type
					? `Studio can’t use the text after "::: ${type}". Write ${blockSubject(subject, "en")}.`
					: "Add the image’s file path or address between the parentheses.",
		fr: ({ type, subject }) =>
			subject === "none"
				? `Retirez le texte après « ::: ${type} ». Ce bloc n’en prend pas.`
				: type
					? `Studio ne peut pas utiliser le texte après « ::: ${type} ». Écrivez ${blockSubject(subject, "fr")}.`
					: "Ajoutez le chemin du fichier ou l’adresse de l’image entre les parenthèses.",
	},
	"svg-data-url": {
		en: "SVG can’t be embedded as a data: URL because it can carry scripts. Use an image file in the project’s assets folder, or a PNG or JPEG data: URL.",
		fr: "Une image SVG ne peut pas être intégrée comme URL data:, car elle peut contenir des scripts. Utilisez un fichier image du dossier assets du projet, ou une URL data: PNG ou JPEG.",
	},
	"unsafe-media-url": {
		en: "This media address isn’t allowed. Use a project file path, or an https: or http: address.",
		fr: "Cette adresse de média n’est pas autorisée. Utilisez le chemin d’un fichier du projet, ou une adresse https: ou http:.",
	},
	"unsafe-link-url": {
		en: "This link address isn’t allowed. Use a project file path, or an https:, http:, mailto: or tel: address.",
		fr: "Cette adresse de lien n’est pas autorisée. Utilisez le chemin d’un fichier du projet, ou une adresse https:, http:, mailto: ou tel:.",
	},
	"root-relative-address": {
		en: "This address starts with a slash, so it won’t work in the exported course. Write the full https:// address. For a file in the course’s assets folder, start the address with /assets/.",
		fr: "Cette adresse commence par une barre oblique et ne fonctionnera pas dans le cours exporté. Écrivez l’adresse https:// complète. Pour un fichier du dossier assets du cours, commencez l’adresse par /assets/.",
	},
	"link-address-space": {
		en: "This link’s address has a space or a line break in it. Remove any space or title before or after the address, and write a space inside it as %20, for example /assets/my%20guide.pdf. If this isn’t a link, write \\[ to show the bracket.",
		fr: "L’adresse de ce lien contient un espace ou un saut de ligne. Retirez tout espace ou titre avant ou après l’adresse, et écrivez %20 pour un espace à l’intérieur, par exemple /assets/mon%20guide.pdf. Si ce n’est pas un lien, écrivez \\[ pour afficher le crochet.",
	},
	"disallowed-child": {
		en: ({ type, child, childKind, rule }) => {
			if (rule === "image-first") return 'Start this "float" block with its image.';
			if (rule === "caption-required") return "Write a caption under the image of this figure.";
			if (rule === "continuation")
				return "Studio can’t read this line here. If it continues the text above, start it with two spaces. Otherwise, remove it.";
			if (child === "back") return 'Put "::: back" directly inside an item of a "cards" block.';
			if (childKind === "block")
				return `${capital(owner.en(child))} can’t go inside ${owner.en(type)}. Put it before or after the "${type}" block.`;
			if (child === "body" && !Object.hasOwn(places, String(type)))
				return `This text can’t go inside ${owner.en(type)}. Put it before or after the block.`;
			return `This can’t go inside ${owner.en(type)}. Move it out, or remove it.`;
		},
		fr: ({ type, child, childKind, rule }) => {
			if (rule === "image-first") return "Commencez ce bloc « float » par son image.";
			if (rule === "caption-required") return "Écrivez une légende sous l’image de cette figure.";
			if (rule === "continuation")
				return "Studio ne peut pas lire cette ligne ici. Si elle continue le texte au-dessus, commencez-la par deux espaces. Sinon, retirez-la.";
			if (child === "back")
				return "Placez « ::: back » directement dans un élément d’un bloc « cards ».";
			if (childKind === "block")
				return `${capital(owner.fr(child))} ne peut pas aller dans ${owner.fr(type)}. Placez-le avant ou après le bloc « ${type} ».`;
			if (child === "body" && !Object.hasOwn(places, String(type)))
				return `Ce texte ne peut pas aller dans ${owner.fr(type)}. Placez-le avant ou après le bloc.`;
			return `Ceci ne peut pas aller dans ${owner.fr(type)}. Déplacez-le ailleurs ou retirez-le.`;
		},
	},
	"child-count": {
		en: ({ type, child, count, min, max }) =>
			`${capital(owner.en(type))} needs ${min === max ? "exactly " : Number(count) < Number(min) ? "at least " : "at most "}${amount(Number(count) < Number(min) ? min : max, child, "en")}. This one has ${count}.`,
		fr: ({ type, child, count, min, max }) =>
			`Il faut ${min === max ? "exactement " : Number(count) < Number(min) ? "au moins " : "au plus "}${amount(Number(count) < Number(min) ? min : max, child, "fr")} dans ${owner.fr(type)}. Ici, il y en a ${count}.`,
	},
	"missing-image-alt": {
		en: "Describe the image between the square brackets, as in ![Description](/assets/image.png), or mark it {decorative}.",
		fr: "Décrivez l’image entre les crochets, comme dans ![Description](/assets/image.png), ou marquez-la {decorative}.",
	},
	"response-invariant": {
		en: (args) => answerProblem(args, "en"),
		fr: (args) => answerProblem(args, "fr"),
	},
	"undefined-glossary-term": {
		en: 'No lesson in this course defines "{term}". Define it once as [{term}]{its definition}, or remove the braces after it. Spelling and capital letters must match.',
		fr: "Aucune leçon de ce cours ne définit « {term} ». Définissez ce terme une fois avec [{term}]{sa définition}, ou retirez les accolades qui le suivent. L’orthographe et les majuscules doivent correspondre.",
	},
	"unknown-cast-speaker": {
		en: "The speaker is not in the course cast.",
		fr: "L’intervenant n’appartient pas à la distribution du cours.",
	},
	"unknown-logic-name": {
		en: ({ line, name, kind, holdsNext }) => {
			if (!holdsNext) return "The logic target is unknown.";
			return kind === "variable"
				? `The condition on line ${line} reads the variable "${name}", but no published lesson declares it and no rule on this page sets it, so Next stays blocked for good. Check the spelling and capital letters. If the name is right, add it with a starting value under "variables:" at the top of the lesson, for example "attempts: 0" or "ready: false", and add a rule that sets it.`
				: `The condition on line ${line} reads @${name}, but no published block has that name, so this rule could block Next for good. Check the spelling and capital letters, or add the name to the block.`;
		},
		fr: ({ line, name, kind, holdsNext }) => {
			if (!holdsNext) return "La cible de la règle est inconnue.";
			return kind === "variable"
				? `La condition de la ligne ${line} lit la variable « ${name} », mais aucune leçon publiée ne la déclare et aucune règle de cette page ne la définit. Suivant reste donc bloqué pour de bon. Vérifiez l’orthographe et les majuscules. Si le nom est exact, ajoutez-le avec une valeur de départ sous « variables: », en haut de la leçon, par exemple « attempts: 0 » ou « ready: false », et ajoutez une règle qui définit la variable.`
				: `La condition de la ligne ${line} lit @${name}, mais aucun bloc publié ne porte ce nom. Cette règle pourrait donc bloquer Suivant pour de bon. Vérifiez l’orthographe et les majuscules, ou ajoutez ce nom au bloc.`;
		},
	},
	"duplicate-logic-name": {
		en: "The logic name is repeated.",
		fr: "Le nom de la règle est répété.",
	},
	"logic-block-other-page": {
		en: ({ line, name, page, pagePath, pageLine, holdsNext }) =>
			holdsNext
				? `The condition on line ${line} can’t read @${name}, because that block is on another page (“${page}”, ${pagePath}:${pageLine}), so this rule could block Next for good. Under “variables:” at the top of the lesson, add a variable, for example “ready: false”. On that other page, add a rule that reads @${name} and sets the variable. Then test the variable in this condition.`
				: "The rule or condition uses a block on another page.",
		fr: ({ line, name, page, pagePath, pageLine, holdsNext }) =>
			holdsNext
				? `La condition de la ligne ${line} ne peut pas lire @${name}, car ce bloc se trouve sur une autre page (« ${page} », ${pagePath}:${pageLine}). Cette règle pourrait donc bloquer Suivant pour de bon. Sous «\u00a0variables:\u00a0», en haut de la leçon, ajoutez une variable, par exemple «\u00a0ready: false\u00a0». Sur cette autre page, ajoutez une règle qui lit @${name} et définit la variable. Testez ensuite la variable dans cette condition.`
				: "La règle ou la condition utilise un bloc d’une autre page.",
	},
	"unknown-page-style": {
		en: "The page style is unknown.",
		fr: "Le style de la page est inconnu.",
	},
	"invalid-course-metadata": {
		en: ({ field, expects }) => {
			if (expects === "text") return `Put quotation marks around the value of "${field}".`;
			if (expects === "names")
				return `Write "${field}" as names and values, one on each indented line below it.`;
			return "Studio can’t read the settings between the --- lines at the top of this lesson. Check the punctuation and indentation near this line, and that a second --- line closes the settings.";
		},
		fr: ({ field, expects }) => {
			if (expects === "text")
				return `Mettez la valeur de « ${field} » entre guillemets droits (").`;
			if (expects === "names")
				return `Écrivez « ${field} » sous forme de noms et de valeurs, un par ligne en retrait en dessous.`;
			return "Studio ne peut pas lire les réglages entre les lignes --- au début de cette leçon. Vérifiez la ponctuation et les retraits près de cette ligne, et qu’une seconde ligne --- ferme les réglages.";
		},
	},
	"invalid-language": {
		en: ({ intended }) =>
			`The language code isn’t valid. Use ${intended ?? "a code such as en, fr or fr-CA"}.`,
		fr: ({ intended }) =>
			`Le code de langue n’est pas valide. Utilisez ${intended ?? "un code comme en, fr ou fr-CA"}.`,
	},
	"spaces-around-equals": {
		en: "Remove the spaces around the equals sign of this setting.",
		fr: "Retirez les espaces autour du signe égal de ce réglage.",
	},
	"missing-settings-close": {
		en: 'Close the settings with "}".',
		fr: "Fermez les réglages avec « } ».",
	},
	"unclosed-setting-quote": {
		en: 'Close the value of this setting with a second ".',
		fr: 'Fermez la valeur de ce réglage avec un second ".',
	},
	"invalid-setting-quote": {
		en: 'Use straight quotation marks (") around the value of this setting.',
		fr: 'Utilisez des guillemets droits (") autour de la valeur de ce réglage.',
	},
	"missing-setting-value": {
		en: "Write a value after the equals sign, or remove the setting.",
		fr: "Écrivez une valeur après le signe égal, ou retirez le réglage.",
	},
	"invalid-setting-key": {
		en: "Start the name of this setting with a letter, and use only letters and numbers in it.",
		fr: "Commencez le nom de ce réglage par une lettre et n’utilisez que des lettres et des chiffres.",
	},
	"invalid-setting-value": {
		en: 'Put the whole value of this setting between straight quotation marks (").',
		fr: 'Mettez toute la valeur de ce réglage entre guillemets droits (").',
	},
	"missing-setting-separator": {
		en: "Separate settings with a space.",
		fr: "Séparez les réglages par une espace.",
	},
	"duplicate-setting": {
		en: "The same setting appears twice in these braces. Keep one of the two.",
		fr: "Le même réglage apparaît deux fois entre ces accolades. Gardez-en un seul.",
	},
	"multiple-settings-groups": {
		en: "Put all the settings of this line in one pair of braces.",
		fr: "Mettez tous les réglages de cette ligne dans une seule paire d’accolades.",
	},
	"settings-not-final": {
		en: "Move the settings in braces to the end of this line.",
		fr: "Déplacez les réglages entre accolades à la fin de cette ligne.",
	},
	"setting-on-body-line": {
		en: ({ name }) =>
			`Settings go in braces at the end of the block’s first line. Move ${name ? `"${name}"` : "this setting"} there.`,
		fr: ({ name }) =>
			`Les réglages vont entre accolades à la fin de la première ligne du bloc. Déplacez-y ${name ? `« ${name} »` : "ce réglage"}.`,
	},
} as const satisfies Record<string, Record<Language, Text>>;

export type LessonErrorCode = keyof typeof messages;

export function lessonErrorMessage(code: LessonErrorCode, locale?: string, args?: Args): string;
export function lessonErrorMessage(code: string, locale?: string, args?: Args): string | undefined;
export function lessonErrorMessage(
	code: string,
	locale = "en",
	args: Args = {},
): string | undefined {
	if (!Object.hasOwn(messages, code)) return undefined;
	const language = locale.toLowerCase().split(/[-_]/)[0] === "fr" ? "fr" : "en";
	const text: Text = messages[code as LessonErrorCode][language];
	if (typeof text === "function") return text(args);
	return text.replace(/\{(\w+)\}/g, (match, name: string) => String(args[name] ?? match));
}
