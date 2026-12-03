import { api } from '@/services/api'
import type { ResourceItem, ShoppingCategory } from '@/types/food'
import type {
  ActiveShoppingList,
  ShoppingRecipeResult,
  ShoppingItem,
  ShoppingItemSuggestion,
  ShoppingListsResponse,
  ShoppingListSummary,
  ManualShoppingItemInput,
  ShoppingItemUpdateInput,
  ShoppingListRemovalResult,
  ShoppingListUser,
  ShoppingListVisibility,
  ShoppingExpenseInput,
  ShoppingExpenseResponse,
} from '@/types/shopping'

export const shoppingApi = {
  suggestions(query: string): Promise<{ data: ShoppingItemSuggestion[] }> {
    return api.get(`/shopping-items/suggestions?query=${encodeURIComponent(query)}`)
  },
  categories(): Promise<{ data: ShoppingCategory[] }> {
    return api.get('/shopping-categories')
  },
  getOpen(): Promise<{ data: ShoppingListSummary[] }> {
    return api.get('/shopping-lists/open')
  },
  createOwn(): Promise<ResourceItem<ActiveShoppingList>> {
    return api.post('/shopping-lists', { new_list: true })
  },
  getShareableUsers(): Promise<{ data: { id: number; name: string }[] }> {
    return api.get('/shopping-lists/shareable-users')
  },
  list(page = 1, historyOnly = false): Promise<ShoppingListsResponse> {
    return api.get(`/shopping-lists?page=${page}${historyOnly ? '&status=closed' : ''}`)
  },
  getList(id: number): Promise<ResourceItem<ActiveShoppingList>> {
    return api.get(`/shopping-lists/${id}`)
  },
  setVisibility(
    id: number,
    visibility: ShoppingListVisibility,
  ): Promise<ResourceItem<ShoppingListSummary>> {
    return api.patch(`/shopping-lists/${id}/visibility`, { visibility })
  },
  getUsers(id: number): Promise<{ data: ShoppingListUser[] }> {
    return api.get(`/shopping-lists/${id}/users`)
  },
  attachUser(id: number, userId: number): Promise<ResourceItem<ShoppingListUser>> {
    return api.post(`/shopping-lists/${id}/users`, { user_id: userId })
  },
  detachUser(id: number, userId: number): Promise<void> {
    return api.delete(`/shopping-lists/${id}/users/${userId}`)
  },
  registerExpense(listId: number, input: ShoppingExpenseInput): Promise<ShoppingExpenseResponse> {
    return api.post(`/shopping-lists/${listId}/expense`, input)
  },
  closeList(listId: number): Promise<ResourceItem<ShoppingListSummary>> {
    return api.post(`/shopping-lists/${listId}/close`)
  },

  addRecipe(listId: number, recipeId: number): Promise<ResourceItem<ShoppingRecipeResult>> {
    return api.post(`/shopping-lists/${listId}/recipes/${recipeId}`)
  },

  removeRecipe(listId: number, recipeId: number): Promise<ResourceItem<ShoppingListRemovalResult>> {
    return api.delete(`/shopping-lists/${listId}/recipes/${recipeId}`)
  },

  addManualItem(
    listId: number,
    input: ManualShoppingItemInput,
  ): Promise<ResourceItem<ShoppingItem>> {
    return api.post(`/shopping-lists/${listId}/items`, input)
  },

  setItemChecked(
    listId: number,
    itemId: number,
    checked: boolean,
  ): Promise<ResourceItem<ShoppingItem>> {
    return api.patch(`/shopping-lists/${listId}/items/${itemId}`, { is_checked: checked })
  },

  updateItem(
    listId: number,
    itemId: number,
    input: ShoppingItemUpdateInput,
  ): Promise<ResourceItem<ShoppingItem>> {
    return api.patch(`/shopping-lists/${listId}/items/${itemId}`, input)
  },

  deleteItem(listId: number, itemId: number): Promise<void> {
    return api.delete(`/shopping-lists/${listId}/items/${itemId}`)
  },

  exportText(listId: number): Promise<{ text: string; status: number }> {
    return api.getText(`/shopping-lists/${listId}/export`)
  },
}
