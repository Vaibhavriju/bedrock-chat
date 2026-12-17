import { create } from 'zustand';
import { Model } from '../@types/conversation';
import { ModelItem } from '../@types/global-config';
import { AVAILABLE_MODEL_KEYS } from '../constants/index';
import { useEffect, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import useLocalStorage from './useLocalStorage';
import useGlobalConfig from './useGlobalConfig';
import { ActiveModels } from '../@types/bot';
import { toCamelCase } from '../utils/StringUtils';

const CLAUDE_SUPPORTED_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

const NOVA_SUPPORTED_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

const LLAMA_SUPPORTED_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

const OPENAI_GPT_6_SUPPORTED_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

const useModelState = create<{
  modelId: Model | undefined;
  setModelId: (m: Model | undefined) => void;
}>((set) => ({
  modelId: undefined, // Will be set by useEffect based on config/localStorage
  setModelId: (m) => {
    set({
      modelId: m,
    });
  },
}));

export const resetModelSelection = () =>
  useModelState.getState().setModelId(undefined);

const useModel = (botId?: string | null, activeModels?: ActiveModels) => {
  const { getGlobalConfig } = useGlobalConfig();
  const { data: globalConfig, error: modelConfigError } = getGlobalConfig();

  const processedActiveModels = useMemo(() => {
    // Early return if activeModels is provided and not empty
    if (activeModels && Object.keys(activeModels).length > 0) {
      return activeModels;
    }

    // Create a new object with all models set to true
    return AVAILABLE_MODEL_KEYS.reduce((acc: ActiveModels, model: Model) => {
      // Optimize string replacement by doing it in one operation
      acc[toCamelCase(model) as keyof ActiveModels] = true;
      return acc;
    }, {} as ActiveModels);
  }, [activeModels]);

  const { t } = useTranslation();

  const availableModels = useMemo<ModelItem[]>(() => {
    return [
      {
        modelId: 'claude-v5.5-sonnet',
        label: 'Claude Sonnet 5.5',
        description:
          'Coding, documents and everyday knowledge work. Reasoning off uses between-tool thinking.',
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v5.5-haiku',
        label: 'Claude Haiku 5.5',
        description:
          'Fast drafting, summaries and high-volume tasks with optional reasoning.',
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'gpt-6.2-sol',
        label: 'GPT-6.2 Sol',
        description: 'Everyday coding, technical writing and business work.',
        supportMediaType: OPENAI_GPT_6_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'gpt-6.2-astra',
        label: 'GPT-6.2 Astra',
        description: 'Complex coding, analysis and longer technical projects.',
        supportMediaType: OPENAI_GPT_6_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4-opus',
        label: t('model.claude-v4-opus.label'),
        description: t('model.claude-v4-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.1-opus',
        label: t('model.claude-v4.1-opus.label'),
        description: t('model.claude-v4.1-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.5-opus',
        label: t('model.claude-v4.5-opus.label'),
        description: t('model.claude-v4.5-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.6-opus',
        label: t('model.claude-v4.6-opus.label'),
        description: t('model.claude-v4.6-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.7-opus',
        label: t('model.claude-v4.7-opus.label'),
        description: t('model.claude-v4.7-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v5.5-opus',
        label: t('model.claude-v5.5-opus.label'),
        description: t('model.claude-v5.5-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
        forceReasoningEnabled: true,
      },
      {
        modelId: 'claude-v4-sonnet',
        label: t('model.claude-v4-sonnet.label'),
        description: t('model.claude-v4-sonnet.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.5-sonnet',
        label: t('model.claude-v4.5-sonnet.label'),
        description: t('model.claude-v4.5-sonnet.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.6-sonnet',
        label: t('model.claude-v4.6-sonnet.label'),
        description: t('model.claude-v4.6-sonnet.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v4.5-haiku',
        label: t('model.claude-v4.5-haiku.label'),
        description: t('model.claude-v4.5-haiku.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v3-haiku',
        label: t('model.claude-v3-haiku.label'),
        description: t('model.claude-v3-haiku.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'claude-v3.5-haiku',
        label: t('model.claude-v3.5-haiku.label'),
        description: t('model.claude-v3.5-haiku.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'claude-v3.5-sonnet',
        label: t('model.claude-v3.5-sonnet.label'),
        description: t('model.claude-v3.5-sonnet.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'claude-v3.5-sonnet-v2',
        label: t('model.claude-v3.5-sonnet-v2.label'),
        description: t('model.claude-v3.5-sonnet-v2.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'claude-v3.7-sonnet',
        label: t('model.claude-v3.7-sonnet.label'),
        description: t('model.claude-v3.7-sonnet.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true,
      },
      {
        modelId: 'claude-v3-opus',
        label: t('model.claude-v3-opus.label'),
        description: t('model.claude-v3-opus.description'),
        supportMediaType: CLAUDE_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      // New Amazon Nova models
      {
        modelId: 'amazon-nova-pro',
        label: t('model.amazon-nova-pro.label'),
        description: t('model.amazon-nova-pro.description'),
        supportMediaType: NOVA_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'amazon-nova-2-lite',
        label: 'Amazon Nova 2 Lite',
        description:
          'Amazon model for fast text work, source files and extracted documents. Reasoning is off in this integration.',
        supportMediaType: NOVA_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'amazon-nova-lite',
        label: t('model.amazon-nova-lite.label'),
        description: t('model.amazon-nova-lite.description'),
        supportMediaType: NOVA_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'amazon-nova-micro',
        label: t('model.amazon-nova-micro.label'),
        description: t('model.amazon-nova-micro.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      // DeepSeek models
      {
        modelId: 'deepseek-r1',
        label: t('model.deepseek-r1.label'),
        description: t('model.deepseek-r1.description'),
        supportMediaType: [],
        supportReasoning: true,
        forceReasoningEnabled: true, // Deep Seek always return reasoning contents.
      },
      // Meta Llama 3 models
      {
        modelId: 'llama3-3-70b-instruct',
        label: t('model.llama3-3-70b-instruct.label'),
        description: t('model.llama3-3-70b-instruct.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      {
        modelId: 'llama3-2-1b-instruct',
        label: t('model.llama3-2-1b-instruct.label'),
        description: t('model.llama3-2-1b-instruct.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      {
        modelId: 'llama3-2-3b-instruct',
        label: t('model.llama3-2-3b-instruct.label'),
        description: t('model.llama3-2-3b-instruct.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      {
        modelId: 'llama3-2-11b-instruct',
        label: t('model.llama3-2-11b-instruct.label'),
        description: t('model.llama3-2-11b-instruct.description'),
        supportMediaType: LLAMA_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      {
        modelId: 'llama3-2-90b-instruct',
        label: t('model.llama3-2-90b-instruct.label'),
        description: t('model.llama3-2-90b-instruct.description'),
        supportMediaType: LLAMA_SUPPORTED_MEDIA_TYPES,
        supportReasoning: false,
      },
      // Moonshot AI / DeepSeek (Batterypool patch)
      {
        modelId: 'kimi-k3',
        label: t('model.kimi-k3.label'),
        description: t('model.kimi-k3.description'),
        supportMediaType: [],
        supportReasoning: true,
        forceReasoningEnabled: true, // Kimi K3 always returns reasoning contents.
      },
      {
        modelId: 'deepseek-v3.2',
        label: t('model.deepseek-v3.2.label'),
        description: t('model.deepseek-v3.2.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      // OpenAI GPT-OSS models
      {
        modelId: 'gpt-oss-20b',
        label: t('model.gpt-oss-20b.label'),
        description: t('model.gpt-oss-20b.description'),
        supportMediaType: [],
        supportReasoning: true,
        forceReasoningEnabled: true, // GPT-OSS always return reasoning contents.
      },
      {
        modelId: 'gpt-oss-120b',
        label: t('model.gpt-oss-120b.label'),
        description: t('model.gpt-oss-120b.description'),
        supportMediaType: [],
        supportReasoning: true,
        forceReasoningEnabled: true, // GPT-OSS always return reasoning contents.
      },
      // OpenAI GPT-6 models
      {
        modelId: 'gpt-6-sol',
        label: t('model.gpt-6-sol.label'),
        description: t('model.gpt-6-sol.description'),
        supportMediaType: OPENAI_GPT_6_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true, // Shows the reasoning summary (reasoning.summary).
      },
      {
        modelId: 'gpt-6-luna',
        label: t('model.gpt-6-luna.label'),
        description: t('model.gpt-6-luna.description'),
        supportMediaType: OPENAI_GPT_6_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true, // Shows the reasoning summary (reasoning.summary).
      },
      {
        modelId: 'gpt-6-astra',
        label: t('model.gpt-6-astra.label'),
        description: t('model.gpt-6-astra.description'),
        supportMediaType: OPENAI_GPT_6_SUPPORTED_MEDIA_TYPES,
        supportReasoning: true, // Shows the reasoning summary (reasoning.summary).
      },
      // Mistral
      {
        modelId: 'mistral-7b-instruct',
        label: t('model.mistral-7b-instruct.label'),
        description: t('model.mistral-7b-instruct.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      {
        modelId: 'mixtral-8x7b-instruct',
        label: t('model.mixtral-8x7b-instruct.label'),
        description: t('model.mixtral-8x7b-instruct.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      {
        modelId: 'mistral-large',
        label: t('model.mistral-large.label'),
        description: t('model.mistral-large.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
      {
        modelId: 'mistral-large-2',
        label: t('model.mistral-large-2.label'),
        description: t('model.mistral-large-2.description'),
        supportMediaType: [],
        supportReasoning: false,
      },
    ].filter((model) => {
      if (!globalConfig) {
        return false;
      }
      // Filter based on global configuration if available
      if (
        globalConfig?.modelAccessConfigured ||
        (globalConfig?.globalAvailableModels &&
          globalConfig.globalAvailableModels.length > 0)
      ) {
        return (
          globalConfig?.globalAvailableModels.includes(model.modelId) ?? false
        );
      }
      // Legacy configurations without an explicit allowlist permit integrated models.
      return true;
    }) as ModelItem[];
  }, [t, globalConfig]);

  const filteredModels = useMemo(
    () =>
      availableModels.filter(
        (model) =>
          processedActiveModels[
            toCamelCase(model.modelId) as keyof ActiveModels
          ] !== false
      ),
    [availableModels, processedActiveModels]
  );
  const { modelId, setModelId } = useModelState();

  // Save the model id by each bot
  const [, setBotModelId] = useLocalStorage(
    botId ? `bot_model_${botId}` : 'temp_model',
    ''
  );

  const getDefaultModel = useCallback((): Model => {
    // Use the default model from global config if available
    const configDefaultModel = globalConfig?.defaultModel as Model | undefined;

    if (configDefaultModel) {
      // Check if the configured default model is available
      const defaultModelAvailable = filteredModels.some(
        (m: ModelItem) => m.modelId === configDefaultModel
      );
      if (defaultModelAvailable) {
        return configDefaultModel;
      }
    }

    // If config default is not available or not set yet, select the first model
    // Returns undefined if no models are available
    return filteredModels[0]?.modelId ?? 'amazon-nova-lite';
  }, [filteredModels, globalConfig?.defaultModel]);

  useEffect(() => {
    if (botId) {
      try {
        const remembered = localStorage.getItem(`bot_model_${botId}`);
        setModelId(remembered ? (remembered as Model) : undefined);
      } catch {
        setModelId(undefined);
      }
    }
  }, [botId, setModelId]);

  // A policy refresh can remove a remembered model. Derive a permitted
  // selection immediately instead of leaving a stale ID in the composer.
  const selectedModelId = filteredModels.some(
    (item) => item.modelId === modelId
  )
    ? modelId!
    : getDefaultModel();
  const model = useMemo(
    () => filteredModels.find((item) => item.modelId === selectedModelId),
    [filteredModels, selectedModelId]
  );

  return {
    modelId: selectedModelId,
    isLoadingModels: !globalConfig && !modelConfigError,
    modelConfigError: Boolean(modelConfigError),
    setModelId: (model: Model) => {
      if (botId) {
        setBotModelId(model);
      }
      setModelId(model);
    },
    applyConversationModel: setModelId,
    model,
    disabledImageUpload: (model?.supportMediaType.length ?? 0) === 0,
    acceptMediaType:
      model?.supportMediaType.flatMap((mediaType: string) => {
        const ext = mediaType.split('/')[1];
        return ext === 'jpeg' ? ['.jpg', '.jpeg'] : [`.${ext}`];
      }) ?? [],
    availableModels: filteredModels,
    forceReasoningEnabled: model?.forceReasoningEnabled ?? false,
    getDefaultModel,
  };
};

export default useModel;
