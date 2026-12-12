<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Payments\Services\FinanceStatisticsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class FinanceStatisticsController extends Controller
{
    public function __invoke(Request $request, FinanceStatisticsService $statistics): JsonResponse
    {
        $filters = $request->validate(['month' => ['required', 'date_format:Y-m']]);

        return response()->json($statistics->getStatistics($request->user(), $filters['month']));
    }
}
