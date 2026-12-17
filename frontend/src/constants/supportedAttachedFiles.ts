// To change the supported text format files, change the extension list below.
export const TEXT_FILE_EXTENSIONS = [
  '.txt',
  '.py',
  '.ipynb',
  '.js',
  '.jsx',
  '.html',
  '.css',
  '.java',
  '.cs',
  '.php',
  '.c',
  '.cpp',
  '.cxx',
  '.h',
  '.hpp',
  '.rs',
  '.R',
  '.Rmd',
  '.swift',
  '.go',
  '.rb',
  '.kt',
  '.kts',
  '.ts',
  '.tsx',
  '.m',
  '.scala',
  '.rs',
  '.dart',
  '.lua',
  '.pl',
  '.pm',
  '.t',
  '.sh',
  '.bash',
  '.zsh',
  '.csv',
  '.log',
  '.ini',
  '.config',
  '.json',
  '.proto',
  '.yaml',
  '.yml',
  '.toml',
  '.lua',
  '.sql',
  '.bat',
  '.md',
  '.coffee',
  '.tex',
  '.latex',
  '.mdx',
  '.tsv',
  '.jsonl',
  '.xml',
  '.scss',
  '.vue',
  '.svelte',
  '.graphql',
  '.gql',
  '.tf',
  '.tfvars',
  '.properties',
];

// Supported non-text file extensions which can be handled on Converse API.
// Ref: https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_DocumentBlock.html
export const NON_TEXT_FILE_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.pptx',
  '.zip',
];

export const SUPPORTED_FILE_EXTENSIONS = [
  ...TEXT_FILE_EXTENSIONS,
  ...NON_TEXT_FILE_EXTENSIONS,
];

// Upload transport limit. Native Bedrock documents remain limited to 4.5 MB / 5 documents.
// Larger PDFs and Office/source archives are processed to bounded text on the server.
export const MAX_FILE_SIZE_MB = 25;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
export const MAX_SPREADSHEET_SIZE_BYTES = 50 * 1024 * 1024;
export const MAX_ATTACHED_FILES = 10;
