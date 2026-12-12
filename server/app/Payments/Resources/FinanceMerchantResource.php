<?php

	namespace App\Payments\Resources;

	use Illuminate\Http\Request;
	use Illuminate\Http\Resources\Json\JsonResource;
	use Illuminate\Support\Facades\Storage;

	class FinanceMerchantResource extends JsonResource
	{
		public function toArray(Request $request): array
		{
			return [
				'id' => $this->id,
				'name' => $this->name,
				'category_id' => (int)$this->category_id,
				'logo_url' => self::logoUrl($this->logo),
				'aliases' => $this->when($request->routeIs('finance.catalog', 'finance.merchants.*') && $request->user()?->is_admin, $this->aliases),
			];
		}

		public static function logoUrl(?string $logo): ?string
		{
			if (!$logo) {
				return null;
			}

			if (preg_match('~\Afinance-merchants/[a-f0-9-]+\.webp\z~', $logo)) {
				return Storage::disk('recipe_images')->url($logo);
			}

			if (preg_match('~\Aimages/merchants/[a-z0-9-]+\.webp\z~', $logo)) {
				return asset($logo);
			}

			return null;
		}
	}