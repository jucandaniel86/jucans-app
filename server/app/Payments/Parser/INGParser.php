<?php

	namespace App\Payments\Parser;

	use App\Payments\Interfaces\ParserInterface;
	use App\Payments\Resources\ParserResource;
	use InvalidArgumentException;

	class INGParser implements ParserInterface
	{
		private const MONTHS = [
			'ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
			'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie',
		];

		public function parse(string $csv): ParserResource
		{
			if (!mb_check_encoding($csv, 'UTF-8')) {
				return new ParserResource('ing', [], [
					'The ING export must be UTF-8.'
				]);
			}

			$transactions = [];
			$errors = [];
			$seen = [];
			$block = null;
			$columns = null;
			$record = 0;

			$stream = fopen('php://temp', 'w+');

			fwrite(
				$stream,
				str_starts_with($csv, "\xEF\xBB\xBF")
					? substr($csv, 3)
					: $csv
			);

			rewind($stream);

			try {
				while (($row = fgetcsv($stream, 0, ',', '"', '')) !== false) {
					$record++;
					$width = count($row);

					$row = array_map(
						fn($value) => trim((string)$value),
						$row
					);

					$row = array_filter(
						$row,
						fn($value) => $value !== ''
					);

					if ($row === []) {
						continue;
					}

					$header = $this->detectHeader($row);

					if ($header !== null) {
						$this->finish(
							$block, $transactions, $errors, $seen
						);

						$block = null;
						$columns = $header;

						continue;
					}

					if ($columns === null) {
						continue;
					}

					$date = $row[$columns['date']] ?? '';
					$text = $row[$columns['text']] ?? '';
					$debit = $row[$columns['debit']] ?? '';
					$credit = $row[$columns['credit']] ?? '';
					if ($credit === '' && isset($columns['alternate_credit'])) {
						$credit = $row[$columns['alternate_credit']] ?? '';
					}

					if ($date !== '' && in_array(rtrim($this->label($date), ': '), ['sold initial', 'sold final'], true)) {
						$this->finish($block, $transactions, $errors, $seen);
						$block = null;
						continue;
					}

					if ($text !== '' && count($row) === 1) {
						if ($block === null) {
							$errors[] = "CSV record {$record}: transaction details without a booking row.";
						} else {
							array_push(
								$block['lines'],
								...preg_split('/\R/u', $text)
							);
						}

						continue;
					}

					$this->finish(
						$block, $transactions, $errors, $seen
					);

					if (
						preg_match('/^\d/u', $date)
						|| (
							$width > max($columns)
							&& $date !== ''
							&& $text !== ''
						)
						|| $debit !== ''
						|| $credit !== ''
					) {
						$block = compact(
								'record',
								'date',
								'text',
								'debit',
								'credit'
							) + ['lines' => []];
					} else {
						$block = null;
					}
				}

				$this->finish(
					$block, $transactions, $errors, $seen
				);
			} finally {
				fclose($stream);
			}

			if ($columns === null) {
				$errors[] = 'The ING transaction header was not found.';
			} elseif ($transactions === [] && $errors === []) {
				$errors[] = 'No transaction rows could be read from the recognized ING layout.';
			}

			return new ParserResource(
				'ing',
				array_values($transactions),
				$errors
			);
		}

		private function detectHeader(array $row): ?array
		{
			$expected = [
				'data' => 'date',
				'detalii tranzactie' => 'text',
				'debit' => 'debit',
				'credit' => 'credit',
			];

			$columns = [];

			foreach ($row as $index => $value) {
				$label = $this->label($value);

				if (isset($expected[$label])) {
					$columns[$expected[$label]] = $index;
				}
			}

			if (count($columns) !== count($expected)) {
				return null;
			}

			// Monthly headers are shifted relative to their booking rows.
			if ($columns['date'] === 1 && $columns['text'] === 4 && $columns['debit'] === 7
				&& in_array($columns['credit'], [8, 9], true)) {
				$legacy = ['date' => 0, 'text' => 3, 'debit' => 6, 'credit' => 8];
				if ($columns['credit'] === 8) {
					$legacy['alternate_credit'] = 7;
				}

				return $legacy;
			}

			return $columns;
		}

		private function finish(?array $block, array &$transactions, array &$errors, array &$seen): void
		{
			if ($block === null) {
				return;
			}

			$record = $block['record'];

			try {
				$transaction = $this->normalize($block);
			} catch (InvalidArgumentException $exception) {
				$errors[] = "CSV record {$record}: {$exception->getMessage()}";

				return;
			}

			$id = $transaction['original_tx_id'];
			if (isset($seen[$id])) {
				unset($transactions[$id]);
				$errors[] = "CSV records {$seen[$id]} and {$record}: ambiguous transaction identity.";

				return;
			}

			$seen[$id] = $record;
			$transactions[$id] = $transaction;
		}

		private function normalize(array $block): array
		{
			if (($block['debit'] === '') === ($block['credit'] === '')) {
				throw new InvalidArgumentException('Expected exactly one debit or credit amount.');
			}

			$type = $block['text'];
			if ($type === '') {
				throw new InvalidArgumentException('Missing transaction type.');
			}

			$date = $this->date($block['date'], 'booking');
			$outgoing = $block['debit'] !== '';
			$direction = $outgoing ? 'outgoing' : 'incoming';
			$booked = $this->decimal($outgoing ? $block['debit'] : $block['credit'], 14, 2, 'booked amount');
			[$fields, $description] = $this->readDetails($block['lines']);

			$original = $this->money($fields['suma'] ?? null, 'original amount');
			$settlement = $this->money($fields['suma transmisa spre decontare'] ?? null, 'settlement amount');
			$rate = $fields['rata ing'] ?? $fields['rata'] ?? null;
			$rate = $rate === null ? null : $this->decimal($rate, 10, 10, 'exchange rate', dotDecimal: isset($fields['rata ing']));
			$currency = $original['currency'] ?? $settlement['currency'] ?? 'RON';
			$amount = $currency === 'RON' ? $booked : ($original['amount'] ?? $settlement['amount']);
			$exchangeRate = $currency === 'RON' ? '1' : $rate;
			if ($currency !== 'RON' && isset($settlement['currency']) && $currency !== $settlement['currency']) {
				$exchangeRate = null;
			}

			$reference = $fields['referinta'] ?? null;
			$authorization = $fields['numar autorizare'] ?? null;
			$authorizationDate = isset($fields['data autorizarii']) ? $this->date($fields['data autorizarii'], 'authorization') : null;
			$identityTerminal = $fields['terminal'] ?? null;
			$merchant = $fields['comerciant'] ?? null;
			$location = $fields['locatie'] ?? null;
			$typeLabel = $this->label($type);
			$isCardPayment = in_array($typeLabel, ['cumparare pos', 'cumparare pos corectie', 'plati cu cardul de tip transfer fonduri'], true);
			$terminal = $identityTerminal ?? ($isCardPayment ? ($fields['tranzactie la'] ?? null) : null);
			if ($isCardPayment && $terminal !== null
				&& preg_match_all('/\s[A-Z]{2}(?=\s)/', $terminal, $markers, PREG_OFFSET_CAPTURE) === 1) {
				$offset = $markers[0][0][1];
				$merchant ??= trim(substr($terminal, 0, $offset));
				$location ??= trim(substr($terminal, $offset));
			}

			$source = $fields['din contul'] ?? null;
			$destination = $fields['in contul'] ?? null;
			$recipient = $fields['catre'] ?? $fields['beneficiar'] ?? $merchant;
			if ($recipient === null && $isCardPayment && $terminal !== null) {
				$recipient = mb_substr($terminal, 0, 255);
			}
			if ($recipient !== null && mb_strlen($recipient) > 255) {
				throw new InvalidArgumentException('Transaction recipient is longer than 255 characters.');
			}

			$id = $this->transactionId($reference, $authorization, $authorizationDate, [
				$date, $typeLabel, $direction, $booked, $currency, $amount,
				$identityTerminal, $source, $destination, $fields['numar card'] ?? null,
			]);

			return [
				'original_tx_id' => $id,
				'provider' => 'ing',
				'tx_type' => $this->transactionType($typeLabel, $outgoing),
				'transaction_date' => $date . ' 00:00:00',
				'amount' => $amount,
				'currency' => $currency,
				'exchange_rate' => $exchangeRate,
				'amount_ron' => $booked,
				'to' => $recipient,
				'details' => array_filter([
					'original_type' => $type,
					'description' => $description,
					'reference' => $reference,
					'authorization_number' => $authorization,
					'authorization_date' => $authorizationDate,
					'terminal' => $terminal,
					'merchant' => $merchant,
					'location' => $location,
					'original_currency' => $original['currency'] ?? null,
					'original_amount' => $original['amount'] ?? null,
					'settlement_currency' => $settlement['currency'] ?? null,
					'settlement_amount' => $settlement['amount'] ?? null,
					'reported_exchange_rate' => $rate,
					'direction' => $direction,
					'source_account' => $source,
					'destination_account' => $destination,
					'sender' => $fields['ordonator'] ?? null,
					'recipient' => $fields['beneficiar'] ?? null,
					'counterparty_phone' => $fields[$outgoing ? 'telefon beneficiar' : 'telefon ordonator']
						?? $fields['numar de telefon'] ?? $fields['numar telefon'] ?? $fields['telefon'] ?? null,
				], fn($value) => $value !== null),
			];
		}

		private function readDetails(array $lines): array
		{
			$fields = [];
			$description = [];
			foreach ($lines as $line) {
				$line = trim($line);
				if ($line === '') {
					continue;
				}

				$parts = explode(':', $line, 2);
				if (count($parts) === 1) {
					$description[] = $line;

					continue;
				}

				$key = $this->label(trim($parts[0]));
				$value = trim($parts[1]);
				if ($value !== '') {
					if (in_array($key, ['detalii', 'mesaj', 'descriere'], true)) {
						$description[] = $value;
					} elseif (isset($fields[$key]) && $fields[$key] !== $value) {
						throw new InvalidArgumentException('Conflicting transaction detail values.');
					}
					$fields[$key] = $value;
				}
			}

			return [$fields, $description === [] ? null : implode("\n", $description)];
		}

		private function transactionId(?string $reference, ?string $authorization, ?string $authorizationDate, array $fields): string
		{
			// ING's long numeric references identify bank entries. Short references
			// and card authorization numbers need the surrounding booking context.
			if ($reference !== null && preg_match('/\A[0-9]{21,22}\z/', $reference)) {
				return $reference;
			}

			if ($reference === null && ($authorization === null || $authorizationDate === null)) {
				throw new InvalidArgumentException('Ambiguous transaction identity: missing reference or dated authorization.');
			}

			return hash('sha256', json_encode([$reference, $authorization, $authorizationDate, ...$fields], JSON_THROW_ON_ERROR));
		}

		private function transactionType(string $label, bool $outgoing): string
		{
			return match (true) {
				!$outgoing && $label === 'cumparare pos corectie' => 'refund',
				str_starts_with($label, 'schimb valutar') => 'exchange',
				$outgoing && $label === 'retragere numerar' => 'debit',
				str_starts_with($label, 'retragere numerar'),
					preg_match('/\btransfer (?:intre |in |din |catre )?contur(?:i|ile) proprii\b/', $label) === 1 => 'transfer',
				str_starts_with($label, 'comision'), str_starts_with($label, 'taxa bancara') => 'fee',
				default => $outgoing ? 'debit' : 'credit',
			};
		}

		private function date(string $value, string $field): string
		{
			if (preg_match('/\A(\d{1,2})\s+(\p{L}+)\s+(\d{4})\z/u', $this->label($value), $parts)) {
				[, $day, $name, $year] = $parts;
				$month = array_search($name, self::MONTHS, true);
				$month = $month === false ? 0 : $month + 1;
			} elseif (preg_match('/\A(\d{1,2})([.\/-])(\d{1,2})\2(\d{4})\z/', $value, $parts)) {
				[, $day, , $month, $year] = $parts;
			} else {
				throw new InvalidArgumentException("Invalid {$field} date.");
			}

			if ((int)$year < 1000 || !checkdate((int)$month, (int)$day, (int)$year)) {
				throw new InvalidArgumentException("Invalid {$field} date.");
			}

			return sprintf('%04d-%02d-%02d', $year, $month, $day);
		}

		private function money(?string $value, string $field): ?array
		{
			if ($value === null) {
				return null;
			}

			if (!preg_match('/\A(.+?)\s+([A-Z]{3})\z/u', $value, $parts)) {
				throw new InvalidArgumentException("Invalid {$field} or currency.");
			}

			return ['amount' => $this->decimal($parts[1], 16, 8, $field), 'currency' => $parts[2]];
		}

		private function decimal(string $value, int $integerDigits, int $scale, string $field, bool $dotDecimal = false): string
		{
			$value = preg_replace('/[\x{00A0}\x{202F}]/u', ' ', trim($value));
			$separator = $dotDecimal && !str_contains($value, ',') ? '\\.' : ',';
			$integer = $separator === ',' ? '(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,3}(?: [0-9]{3})+)' : '[0-9]+';
			if (!preg_match("/\A[+-]?({$integer})(?:{$separator}([0-9]{1,{$scale}}))?\z/", $value, $parts)) {
				throw new InvalidArgumentException("Invalid {$field}.");
			}

			$whole = ltrim(str_replace(['.', ' '], '', $parts[1]), '0');
			$fraction = rtrim($parts[2] ?? '', '0');
			if (strlen($whole) > $integerDigits || ($whole === '' && $fraction === '')) {
				throw new InvalidArgumentException("Invalid {$field}.");
			}

			return ($whole === '' ? '0' : $whole) . ($fraction === '' ? '' : '.' . $fraction);
		}

		private function label(string $value): string
		{
			return strtr(mb_strtolower($value, 'UTF-8'), [
				'ă' => 'a', 'â' => 'a', 'î' => 'i', 'ș' => 's', 'ş' => 's', 'ț' => 't', 'ţ' => 't',
			]);
		}
	}
