<?php

namespace App\Services;

use App\Enums\ProjectStatus;
use App\Enums\ProjectTaskExecutionType;
use App\Http\Requests\Project\SaveProjectCustomFieldRequest;
use App\Http\Requests\Project\SaveProjectFieldOptionRequest;
use App\Http\Requests\Project\SaveProjectNoteTypeRequest;
use App\Http\Requests\Project\SaveProjectTaskScheduleRequest;
use App\Http\Requests\Project\StoreProjectRequest;
use App\Http\Requests\Project\StoreProjectTaskRequest;
use App\Models\Project;
use App\Models\ProjectTask;
use Closure;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use stdClass;

class ProjectImportValidator
{
    public function __construct(
        private readonly ProjectNoteConfigurationService $configuration,
        private readonly ProjectTaskService $tasks,
        private readonly ProjectTaskScheduleService $schedules,
    ) {}

    public function validate(mixed $document): array
    {
        $data = $this->document($document, 'project');
        $projectRules = (new StoreProjectRequest)->rules();
        $name = $this->values($data, ['project_name' => $projectRules['name']]);
        $settings = $this->object($data['settings'] ?? null, 'settings', ['general', 'default_note']);
        $generalRules = Arr::only($projectRules, ['description', 'progress_type', 'default_execution_type', 'note_template']);
        $general = $this->object($settings['general'] ?? null, 'settings.general', array_keys($generalRules));
        $general = array_replace(
            Arr::only((new Project)->getAttributes(), ['progress_type', 'default_execution_type']),
            $this->values($general, $generalRules, 'settings.general'),
        );
        $settingsResult = ['general' => $general];
        if (array_key_exists('default_note', $settings)) {
            $settingsResult['default_note'] = $this->note($settings['default_note']);
        }

        $this->require(is_array($data['tasks'] ?? null), 'tasks', 'Introdu o listă de taskuri. Poate fi goală.');
        $tasks = $this->taskList($data['tasks'], $general['default_execution_type']);

        return ['schema_version' => 1, 'import_type' => 'project', ...$name, 'settings' => $settingsResult, 'tasks' => $tasks];
    }

    public function validateTasks(mixed $document, Project $project): array
    {
        $data = $this->document($document, 'tasks');
        $name = $this->values($data, ['project_name' => (new StoreProjectRequest)->rules()['name']]);
        $this->require(is_array($data['tasks'] ?? null) && $data['tasks'] !== [], 'tasks', 'Introdu cel puțin un task.');

        return [
            'schema_version' => 1,
            'import_type' => 'tasks',
            ...$name,
            'destination' => ['id' => $project->id, 'name' => $project->name],
            'tasks' => $this->taskList($data['tasks'], $project->default_execution_type->value),
        ];
    }

    private function document(mixed $document, string $type): array
    {
        // Check the import type before reporting properties specific to the other flow.
        $this->require($document instanceof stdClass, 'document', 'Introdu un obiect JSON.');
        $this->require(($document->schema_version ?? null) === 1, 'schema_version', 'Versiunea acceptată este 1.');
        $this->require(is_string($document->import_type ?? null) && trim($document->import_type) === $type,
            'import_type', "Pentru această acțiune folosește „{$type}”.");
        $keys = ['schema_version', 'import_type', 'project_name', 'tasks'];
        if ($type === 'project') {
            $keys[] = 'settings';
        }

        return $this->object($document, 'document', $keys);
    }

    private function taskList(array $tasks, string $execution): array
    {
        $result = [];
        foreach ($tasks as $index => $task) {
            $result[] = $this->task($task, $execution, "tasks.$index");
        }

        return $result;
    }

    private function note(mixed $input): array
    {
        $path = 'settings.default_note';
        $rules = Arr::only((new SaveProjectNoteTypeRequest)->rules(), ['name', 'description', 'template']);
        $note = $this->object($input, $path, [...array_keys($rules), 'fields']);
        $data = $this->values($note, $rules, $path);
        $this->require(is_array($note['fields'] ?? null), "$path.fields", 'Introdu o listă de câmpuri. Poate fi goală.');
        $fields = [];
        $keys = [];
        foreach ($note['fields'] as $index => $inputField) {
            $fieldPath = "$path.fields.$index";
            $field = $this->field($inputField, $fieldPath);
            $this->require(! isset($keys[$field['key']]), "$fieldPath.key", 'Cheia câmpului trebuie să fie unică în proiect.');
            $keys[$field['key']] = true;
            $fields[] = $field;
        }

        return [...$data, 'fields' => $fields];
    }

    private function field(mixed $input, string $path): array
    {
        $rules = Arr::only((new SaveProjectCustomFieldRequest)->rules(), ['name', 'key', 'type', 'description', 'unit', 'min', 'max', 'step', 'aggregation']);
        $field = $this->object($input, $path, [...array_keys($rules), 'required', 'options']);
        $data = $this->at($path, fn () => $this->configuration->validateFieldDefinition(Arr::only($field, array_keys($rules))));
        $required = $this->values($field, ['required' => ['sometimes', 'boolean']], $path);
        $data['required'] = (bool) ($required['required'] ?? false);
        if ($data['type'] !== 'select') {
            $this->require(! array_key_exists('options', $field), "$path.options", 'Opțiunile sunt permise doar pentru câmpuri Select.');

            return $data;
        }

        $this->require(is_array($field['options'] ?? null) && $field['options'] !== [], "$path.options", 'Adaugă cel puțin o opțiune Select.');
        $data['options'] = [];
        $optionRules = Arr::only((new SaveProjectFieldOptionRequest)->rules(), ['label']);
        foreach ($field['options'] as $index => $option) {
            $optionPath = "$path.options.$index";
            $data['options'][] = $this->values($this->object($option, $optionPath, ['label']), $optionRules, $optionPath);
        }

        return $data;
    }

    private function task(mixed $input, string $execution, string $path): array
    {
        $rules = Arr::only((new StoreProjectTaskRequest)->rules(), [
            'title', 'description', 'execution_type', 'review_mode', 'priority', 'status',
            'scheduled_date', 'scheduled_time', 'due_date', 'due_time', 'show_in_daily_widget',
        ]);
        $task = $this->object($input, $path, [...array_keys($rules), 'schedule']);
        $model = new ProjectTask(['execution_type' => $execution, ...$this->values($task, $rules, $path)]);
        $this->at($path, fn () => $this->tasks->validateCreation($model));
        $data = $model->getAttributes();
        $data['show_in_daily_widget'] = $model->show_in_daily_widget;

        if ($model->execution_type === ProjectTaskExecutionType::RECURRING) {
            $this->require($model->status === ProjectStatus::ACTIVE, "$path.status", 'Pentru a avea o regulă, taskul recurent trebuie să fie activ.');
            $scheduleRules = (new SaveProjectTaskScheduleRequest)->rules();
            $schedulePath = "$path.schedule";
            $schedule = $this->object($task['schedule'] ?? null, $schedulePath, array_keys(Arr::except($scheduleRules, ['weekdays.*'])));
            $this->require(! isset($schedule['weekdays']) || is_array($schedule['weekdays']), "$schedulePath.weekdays", 'Introdu o listă de zile.');
            $data['schedule'] = $this->values($schedule, $scheduleRules, $schedulePath);
            $this->at($schedulePath, fn () => $this->schedules->validateDates($data['schedule']));
        } else {
            $this->require(! array_key_exists('schedule', $task), "$path.schedule", 'Recurența este permisă doar pentru taskuri recurring.');
        }

        return $data;
    }

    private function object(mixed $input, string $path, array $keys): array
    {
        $this->require($input instanceof stdClass, $path, 'Introdu un obiect JSON.');
        $data = (array) $input;
        foreach (array_diff(array_keys($data), $keys) as $key) {
            $this->require(false, "$path.$key", 'Câmpul nu face parte din contractul de import.');
        }

        foreach ($data as $key => $value) {
            if (is_string($value)) {
                $value = $key === 'template' ? $value : trim($value);
                $data[$key] = $value === '' ? null : $value;
            }
        }

        return $data;
    }

    private function values(array $input, array $rules, string $path = ''): array
    {
        $data = $this->at($path, fn () => Validator::make($input, $rules)->validate());
        foreach (['description', 'template', 'note_template'] as $key) {
            if (isset($data[$key])) {
                $field = $path === '' ? $key : "$path.$key";
                $this->require(strlen($data[$key]) <= 65535, $field, 'Textul poate avea cel mult 65.535 de octeți.');
            }
        }

        return $data;
    }

    public function at(string $path, Closure $operation): mixed
    {
        try {
            return $operation();
        } catch (ValidationException $exception) {
            if ($path === '') {
                throw $exception;
            }
            $errors = [];
            foreach ($exception->errors() as $key => $messages) {
                $errors["$path.$key"] = $messages;
            }

            throw ValidationException::withMessages($errors);
        }
    }

    private function require(bool $valid, string $path, string $message): void
    {
        if (! $valid) {
            throw ValidationException::withMessages([$path => $message]);
        }
    }
}
