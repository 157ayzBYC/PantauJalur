<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateCameraRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'region_id' => ['sometimes', 'required', 'integer', 'exists:regions,id'],
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'location_hint' => ['sometimes', 'required', 'string', 'max:255'],
            'latitude' => ['sometimes', 'required', 'numeric', 'between:-90,90'],
            'longitude' => ['sometimes', 'required', 'numeric', 'between:-180,180'],
            'stream_url' => ['sometimes', 'required', 'url', 'max:2048'],
            'stream_type' => ['sometimes', 'required', 'in:hls,embed,snapshot'],
            'status' => ['sometimes', 'required', 'in:online,offline,maintenance'],
        ];
    }
}
