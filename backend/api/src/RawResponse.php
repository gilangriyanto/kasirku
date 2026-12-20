<?php
declare(strict_types=1);

namespace Kasirku;

/** Respons non-JSON (mis. unduhan CSV). */
final class RawResponse
{
    public function __construct(public readonly string $contentType, public readonly string $filename, public readonly string $body, public readonly ?string $path = null) {}
    // $path: kirim isi berkas secara bertahap (hemat memori untuk cadangan besar); $body diabaikan.
}
