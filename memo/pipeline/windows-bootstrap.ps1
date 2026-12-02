# One-time setup for memo/pipeline/run.py on Windows (no WSL). Run from PowerShell:
#   conda create -y -n mine-env python     (once, creates the virtual environment)
#   conda activate mine-env                (in every new shell before running the pipeline)
#   .\memo\pipeline\windows-bootstrap.ps1  (once, installs into the active environment)
# Then:
#   python memo\pipeline\run.py --mine-data ~/ws/mine-bosch --agent copilot [--dry-run]

$ErrorActionPreference = 'Stop'

if ($env:CONDA_DEFAULT_ENV -ne 'mine-env') {
    throw "Activate the environment first: conda create -y -n mine-env python; conda activate mine-env"
}

# pypi.org explicitly: a corporate default index may reject the credentials.
$index = 'https://pypi.org/simple'

# Binary wheels only: a very new Python has none for onnxruntime, and building av from source fails.
# faster-whisper is installed --no-deps because it wants onnxruntime, which is used only by the VAD
# filter, and run.py does not use that.
python -m pip install --only-binary=:all: --index-url $index --no-deps faster-whisper
python -m pip install --only-binary=:all: --index-url $index tzdata ctranslate2 av numpy tokenizers huggingface-hub tqdm

# The model (~1.6 GB) downloads on the first run; Windows cannot symlink its cache without Developer Mode.
[Environment]::SetEnvironmentVariable('HF_HUB_DISABLE_SYMLINKS_WARNING', '1', 'User')

# At least one agent CLI is needed, chosen with --agent.
foreach ($t in 'git', 'copilot', 'claude') {
    if (Get-Command $t -ErrorAction SilentlyContinue) { "ok:      $t" } else { "missing: $t" }
}

python -c "import faster_whisper, av, tzdata; print('faster-whisper', faster_whisper.__version__)"
