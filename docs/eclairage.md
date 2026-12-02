# Allumer, éteindre et déposer une source

| Où | Comment |
|---|---|
| Portrait de Combat UI | Clique sur la flamme pour prendre en main, allumer ou éteindre la source choisie. |
| Clic droit sur le token | Choisis **Allumer / éteindre**, puis l’action associée à l’objet. |
| Inventaire du personnage | Fais un clic droit sur la source et choisis **Allumer** ou **Éteindre**. Si l’objet fournit une activité d’allumage, tu peux aussi l’utiliser. |
| Case de Combat UI | Fais un clic droit sur la case de la source. Une torche sans activité utilitaire peut aussi se basculer au clic gauche. |
| Boîte à amadou | Utilise son activité et choisis la source si plusieurs sont disponibles. |
| États et effets | Pour éteindre une source déjà allumée, fais un clic droit sur son effet dans la liste et choisis **Éteindre**. |

Combat UI fournit les commandes du portrait, des cases et du menu du token, ainsi que la liste **États et effets**. Avec DAS Core seul, tu peux utiliser l’inventaire et la boîte à amadou.

Sur la fiche Foundry d’origine ou dans Tidy, ouvre le menu de la lanterne dans l’inventaire. La durée restante s’affiche à côté de **Allumer** ou **Éteindre**. Quand tu rallumes une lanterne vide, DAS affiche les combustibles compatibles de l’inventaire, avec le temps de combustion de chaque unité (hh:mm). Choisis un combustible ou laisse la source éteinte. S’il reste du combustible, le rallumage reprend cette réserve.

La **Jauge de combustible** sous les jetons est activée par défaut. Chaque joueur peut la régler dans **Réglages DAS → DAS Lumière → Lumières**. L’infobulle de la barre d’action et la jauge suivent l’horloge du monde.

Dans **Réglages DAS → DAS Core → Vision → Vision et lumière**, le réglage **Supprimer les torches consumées** retire par défaut une unité de l’inventaire à la fin de sa combustion. Si tu désactives ce réglage, la torche reste dans l’inventaire et peut être rallumée.

Avec DAS Lumière, active **Réglages DAS → Lumières → Déposer et ramasser** pour déposer une source allumée. Avec un MJ connecté, fais un clic droit sur le porteur, puis choisis **Déposer au sol**. Pour la reprendre, approche un porteur autorisé à 1,5 m (5 pi) sur le même niveau. Avec ce porteur sélectionné, fais un clic droit sur la source au sol ou sur le porteur lui-même, puis choisis **Ramasser une source**. La source garde le combustible qu’il lui reste et reste allumée si le porteur a une main libre. Sinon, elle est rangée éteinte.

Quand un MJ est connecté, chacun peut déplacer une source visible sans la ramasser en la faisant glisser sur la scène. Le MJ peut activer **Verrouiller les lumières au sol** dans l’onglet **Lumières** pour les immobiliser. Ce réglage est désactivé par défaut.

Pour éteindre ou rallumer une source au sol, fais un clic droit dessus et choisis **Allumer / éteindre**. Pour une lanterne sourde, choisis **Orienter le faisceau**, déplace la souris, puis clique pour valider. **Échap** annule. Les joueurs sélectionnent leur porteur à 1,5 m de la source, sur le même niveau. Le MJ peut utiliser ces commandes à n’importe quelle distance.

Une source éteinte au sol conserve sa réserve. Pour recharger une lanterne vide, ramasse-la et rallume-la avec de l’huile dans l’inventaire. Le chat annonce l’extinction, la recharge et la fin de combustion. Quand **Vacillement en fin de réserve** est activé, il annonce aussi le début du vacillement.

Pour une lanterne à capuchon, utilise le bouton à côté de la flamme du portrait ou **Capuchon de la lanterne** dans le menu du token. Dans **Configurer les contrôles → DAS · Combat UI**, tu peux attribuer un raccourci à **Ouvrir ou fermer le capuchon**.

Pour diriger le faisceau d’une lanterne sourde, active la visée dans **Réglages DAS → Lumières**. Maintiens **Alt gauche**, déplace la souris pour orienter le faisceau en direct, puis relâche pour valider. **Échap** annule la visée.

Le MJ peut ouvrir **Réglages DAS → DAS Lumière → Lumières → Configurer les lumières**. Les onglets **Sources** et **Combustibles** affichent leurs entrées à gauche. Sélectionne une entrée pour la modifier ou utilise le bouton en bas de la liste pour en créer une. Dans **Sources**, règle la couleur et l’intensité de la lumière vive et faible avec l’aperçu, puis configure le profil et choisis ses combustibles. Dans **Combustibles**, règle la durée par unité et associe un ou plusieurs objets au groupe. Pour associer un objet à une source ou à un groupe, glisse-le dans la zone prévue ou ouvre le navigateur de compendiums avec le bouton **Compendium**.
