/*
 * LE DOIGT, LE PINCEMENT ET LA MOLETTE SUR UN PLAN SERVI.
 *
 * Le pendant navigateur de `geste.ts`, qui porte l'arithmetique. Ici il n'y a
 * que des evenements : on suit le pointeur, on deforme les couches du plan
 * pour qu'elles collent au doigt, et quand le geste s'arrete on le rend a
 * l'appelant, qui sait quelle vue charger. Aucun style, aucune adresse, aucun
 * reseau : chaque site garde les siens.
 *
 * TOUT EST UNE AMELIORATION. Sans ce module, le plan se pilote par ses liens.
 *
 * QUATRE CHOSES QUI SE PAIENT SI ON LES OUBLIE :
 *
 * 1. UN CLIC DOIT PASSER. Les parcelles sont des liens : sans seuil, le
 *    moindre tremblement devient un deplacement et vole le clic.
 * 2. UN CLIC QUI SUIT UN DEPLACEMENT N'EN EST PAS UN. Relacher le doigt sur une
 *    parcelle n'ouvre pas sa page.
 * 3. LE GESTE PARTI D'UNE COMMANDE LUI APPARTIENT. `saufSur` nomme ce qui, pose
 *    sur le plan, n'est pas le plan.
 * 4. UN LIEN SE LAISSE TRAINER PAR LA SOURIS. Le navigateur demarre alors SON
 *    glisser-deposer et le plan ne recoit plus rien : on l'annule.
 *
 * La page doit poser `touch-action: none` sur l'element suivi, sinon le
 * navigateur garde le doigt pour faire defiler et annule le pointeur.
 */

import { agrandi, glisse, IMMOBILE, type Echelle, type Geste } from './geste.ts';

/*
 * SOUS CE DEPLACEMENT, EN PIXELS D'ECRAN, LE GESTE EST UN CLIC. Un doigt qui
 * tape glisse de 5 a 10 pixels avant de se lever : a 5, une parcelle tapee
 * sur telephone deplacait le plan au lieu de s'ouvrir (mesure du 2026-12-02).
 * La souris, elle, ne tremble pas.
 */
const SEUIL_SOURIS = 5;
const SEUIL_DOIGT = 12;
const seuilDe = (type: string): number => (type === 'mouse' ? SEUIL_SOURIS : SEUIL_DOIGT);
/** Ce qu'on attend, apres la derniere molette, avant de rendre le geste. */
const REPOS = 320;
/** Le pas d'un cran de molette, et le plus grand pas d'un seul evenement. */
const CRAN = 1.2;
/*
 * UN PAVE TACTILE N'EST PAS UNE MOLETTE. Une molette envoie un evenement par
 * cran, d'une centaine d'unites ; un pave en envoie des dizaines, de quelques
 * unites chacun. Un pas fixe par evenement faisait 1,2 puissance 30 d'un seul
 * balayage : le plan partait au bout de son echelle. Le pas suit donc la
 * quantite, et un cran de molette entier reste 1,2.
 */
const PAR_UNITE = Math.log(CRAN) / 100;

/** Ce que le pilote demande a une couche : un style ou ecrire la deformation. */
export interface Couche {
	readonly style: { transform: string; transformOrigin: string };
}

export interface Reglages {
	/** Les couches a deformer ensemble : l'image de fond, le dessin, les mesures. */
	readonly couches: readonly Couche[];
	/** La largeur au sol du dessin servi, en metres : elle borne le zoom. */
	readonly largeurMetres: number;
	/** L'echelle de la page, si ce n'est pas celle de `vue.ts` : elle borne le zoom. */
	readonly echelle?: Echelle;
	/** Le selecteur de ce qui, sur le plan, garde son propre geste. */
	readonly saufSur?: string;
	/** Le geste s'est arrete. A l'appelant de charger la vue, ou de `remettre`. */
	readonly surFin: (geste: Geste) => void;
}

export interface Prise {
	/** Le dessin revient a sa place : la vue neuve est posee, ou rien n'a bouge. */
	readonly remettre: () => void;
	/** Plus aucun evenement n'est ecoute. */
	readonly lacher: () => void;
}

interface Point {
	readonly x: number;
	readonly y: number;
}

const milieu = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const ecart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Suit le geste sur `carte` et le rend a `surFin` quand il s'arrete.
 *
 * Le dessin reste deforme apres `surFin` : c'est ce que le lecteur regarde
 * pendant que la vue neuve arrive. L'appelant appelle `remettre` quand elle est
 * posee.
 */
export function suivreLeGeste(carte: HTMLElement, reglages: Reglages): Prise {
	const { couches, largeurMetres, echelle, saufSur, surFin } = reglages;
	let geste: Geste = IMMOBILE;
	const doigts = new Map<number, Point>();
	let origine: Point | null = null;
	let parti = false;
	let glisseALInstant = false;
	let attente: ReturnType<typeof setTimeout> | undefined;

	const boite = (): DOMRect => carte.getBoundingClientRect();

	const poser = (): void => {
		const r = boite();
		const deformation =
			geste === IMMOBILE
				? ''
				: `translate(${(geste.tx * r.width).toFixed(2)}px, ${(geste.ty * r.height).toFixed(2)}px) scale(${geste.k.toFixed(4)})`;
		for (const couche of couches) {
			couche.style.transformOrigin = '0 0';
			couche.style.transform = deformation;
		}
	};

	const enFraction = (p: Point): Point => {
		const r = boite();
		return { x: (p.x - r.left) / (r.width || 1), y: (p.y - r.top) / (r.height || 1) };
	};

	const finir = (): void => {
		clearTimeout(attente);
		surFin(geste);
	};

	const surMolette = (e: WheelEvent): void => {
		/* Un defilement purement horizontal ne demande aucun agrandissement. */
		if (e.deltaY === 0) return;
		const p = enFraction({ x: e.clientX, y: e.clientY });
		const facteur = Math.min(CRAN, Math.max(1 / CRAN, Math.exp(-e.deltaY * PAR_UNITE)));
		const voulu = agrandi(geste, facteur, p.x, p.y, largeurMetres, echelle);
		/* En butee, le plan ne retient pas la molette : la page defile. */
		if (voulu.k === geste.k) return;
		e.preventDefault();
		geste = voulu;
		poser();
		clearTimeout(attente);
		/* Pendant un glissement, la fin appartient au relachement. */
		if (!parti) attente = setTimeout(finir, REPOS);
	};

	const surAppui = (e: PointerEvent): void => {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		const cible = e.target as Element | null;
		if (saufSur !== undefined && cible?.closest(saufSur) != null) return;
		doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (doigts.size === 1) {
			origine = { x: e.clientX, y: e.clientY };
			parti = false;
		}
		/* Un second doigt est un pincement : il n'attend aucun seuil. */
		if (doigts.size === 2) partir();
	};

	/*
	 * UN DEPLACEMENT QUI COMMENCE PREND LA FIN DU GESTE. Le repos d'une molette
	 * donnee juste avant courait encore : il expirait au milieu du glissement,
	 * `surFin` demandait une vue intermediaire, puis une seconde au relachement
	 * (audit Codex du 2026-12-03).
	 */
	function partir(): void {
		parti = true;
		clearTimeout(attente);
	}

	const surMouvement = (e: PointerEvent): void => {
		const avant = doigts.get(e.pointerId);
		if (avant === undefined) return;
		/*
		 * UNE SOURIS SANS BOUTON NE GLISSE RIEN. Relachee hors de la carte avant
		 * le seuil, donc avant la capture, son relachement n'arrive jamais ici ;
		 * a son retour le plan suivait le simple survol.
		 */
		if (e.pointerType === 'mouse' && e.buttons === 0) {
			surRelache(e);
			return;
		}
		const ici: Point = { x: e.clientX, y: e.clientY };
		if (!parti) {
			if (origine === null || ecart(ici, origine) < seuilDe(e.pointerType)) return;
			partir();
		}
		glisseALInstant = true;
		carte.setPointerCapture(e.pointerId);
		const r = boite();
		if (doigts.size >= 2) {
			const [autreId] = [...doigts.keys()].filter((id) => id !== e.pointerId);
			const autre = autreId === undefined ? undefined : doigts.get(autreId);
			if (autre !== undefined) {
				const centreAvant = milieu(avant, autre);
				const centreApres = milieu(ici, autre);
				geste = glisse(
					geste,
					(centreApres.x - centreAvant.x) / (r.width || 1),
					(centreApres.y - centreAvant.y) / (r.height || 1)
				);
				const facteur = ecart(ici, autre) / (ecart(avant, autre) || 1);
				const p = enFraction(centreApres);
				geste = agrandi(geste, facteur, p.x, p.y, largeurMetres, echelle);
			}
		} else {
			geste = glisse(
				geste,
				(ici.x - avant.x) / (r.width || 1),
				(ici.y - avant.y) / (r.height || 1)
			);
		}
		doigts.set(e.pointerId, ici);
		poser();
	};

	function surRelache(e: PointerEvent): void {
		if (!doigts.delete(e.pointerId)) return;
		if (doigts.size > 0) return;
		origine = null;
		if (!parti) return;
		parti = false;
		/* Le drapeau survit d'un tour de boucle : le clic part APRES le
		   relachement, et il doit encore savoir qu'il vient d'un deplacement. */
		setTimeout(() => {
			glisseALInstant = false;
		}, 0);
		finir();
	}

	const surClic = (e: Event): void => {
		if (glisseALInstant) {
			e.preventDefault();
			e.stopPropagation();
		}
	};

	const surTraine = (e: Event): void => {
		e.preventDefault();
	};

	carte.addEventListener('wheel', surMolette, { passive: false });
	carte.addEventListener('pointerdown', surAppui);
	carte.addEventListener('pointermove', surMouvement);
	carte.addEventListener('pointerup', surRelache);
	carte.addEventListener('pointercancel', surRelache);
	carte.addEventListener('click', surClic, true);
	carte.addEventListener('dragstart', surTraine);

	return {
		remettre: (): void => {
			geste = IMMOBILE;
			poser();
		},
		lacher: (): void => {
			clearTimeout(attente);
			carte.removeEventListener('wheel', surMolette);
			carte.removeEventListener('pointerdown', surAppui);
			carte.removeEventListener('pointermove', surMouvement);
			carte.removeEventListener('pointerup', surRelache);
			carte.removeEventListener('pointercancel', surRelache);
			carte.removeEventListener('click', surClic, true);
			carte.removeEventListener('dragstart', surTraine);
		}
	};
}
