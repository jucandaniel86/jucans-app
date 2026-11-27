export type MenuRouteName =
  | 'home'
  | 'recipes'
  | 'recipe-favorites'
  | 'recipe-create'
  | 'shopping-list'
  | 'shopping-lists'
  | 'diets-lists'
  | 'admin-authors'
  | 'admin-ingredients'
  | 'admin-recipe-reviews'
  | 'meditation'
  | 'projects'

export type MenuMarkerClass =
  'drawer-link__mark--turquoise' | 'drawer-link__mark--pink' | 'drawer-link__mark--yellow'

export interface MenuItem {
  id: string
  label: string
  routeName: MenuRouteName | null
  markerClass: MenuMarkerClass
  icon?: 'heart'
  restricted: boolean
  hideWhenRestricted?: boolean
  soon: boolean
}

export interface MenuSection {
  id: string
  label: string | null
  dividerBefore: boolean
  items: MenuItem[]
}

export const MENU_SECTIONS: MenuSection[] = [
  {
    id: 'main',
    label: null,
    dividerBefore: false,
    items: [
      {
        id: 'home',
        label: 'Acasa',
        routeName: 'home',
        markerClass: 'drawer-link__mark--turquoise',
        restricted: false,
        soon: false,
      },
      {
        id: 'projects',
        label: 'Projects',
        routeName: 'projects',
        markerClass: 'drawer-link__mark--turquoise',
        restricted: false,
        soon: false,
      },
    ],
  },
  {
    id: 'food',
    label: 'Mâncare',
    dividerBefore: false,
    items: [
      {
        id: 'recipes',
        label: 'Rețete',
        routeName: 'recipes',
        markerClass: 'drawer-link__mark--pink',
        restricted: false,
        soon: false,
      },
      {
        id: 'recipe-favorites',
        label: 'Rețete favorite',
        routeName: 'recipe-favorites',
        markerClass: 'drawer-link__mark--pink',
        icon: 'heart',
        restricted: false,
        soon: false,
      },
      {
        id: 'recipe-create',
        label: 'Adaugă rețetă',
        routeName: 'recipe-create',
        markerClass: 'drawer-link__mark--yellow',
        restricted: true,
        soon: false,
      },
    ],
  },
  {
    id: 'shopping',
    label: null,
    dividerBefore: false,
    items: [
      {
        id: 'shopping',
        label: 'Liste de cumpărături',
        routeName: 'shopping-lists',
        markerClass: 'drawer-link__mark--turquoise',
        restricted: false,
        soon: false,
      },
    ],
  },

  {
    id: 'diets',
    label: null,
    dividerBefore: false,
    items: [
      {
        id: 'diets-list',
        label: 'Diete',
        routeName: 'diets-lists',
        markerClass: 'drawer-link__mark--turquoise',
        restricted: true,
        soon: false,
      },
    ],
  },

  {
    id: 'administration',
    label: 'Administration',
    dividerBefore: true,
    items: [
      {
        id: 'meditation',
        label: 'Meditation',
        routeName: 'meditation',
        markerClass: 'drawer-link__mark--turquoise',
        restricted: true,
        hideWhenRestricted: true,
        soon: false,
      },
      {
        id: 'admin-authors',
        label: 'Authors',
        routeName: 'admin-authors',
        markerClass: 'drawer-link__mark--pink',
        restricted: true,
        soon: false,
      },
      {
        id: 'admin-ingredients',
        label: 'Ingrediente',
        routeName: 'admin-ingredients',
        markerClass: 'drawer-link__mark--turquoise',
        restricted: true,
        soon: false,
      },
      {
        id: 'admin-recipe-reviews',
        label: 'Verificare rețete',
        routeName: 'admin-recipe-reviews',
        markerClass: 'drawer-link__mark--yellow',
        restricted: true,
        soon: false,
      },
    ],
  },
]
