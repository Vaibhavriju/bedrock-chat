import {
  DisplayMessageContent,
  MessageMap,
  RelatedDocument,
  UsedChunk,
} from '../@types/conversation';

export const convertMessageMapToArray = (
  messageMap: MessageMap,
  currentMessageId: string
): DisplayMessageContent[] => {
  const seen = new Set<string>();
  const selected = messageMap[currentMessageId];
  let id: string | undefined = selected
    ? currentMessageId
    : Object.keys(messageMap).find((key) => messageMap[key].parent === null);
  const path: string[] = [];

  // Walk ancestors once, then follow the selected branch to its leaf.
  let parent = id ? messageMap[id].parent : null;
  if (id) {
    seen.add(id);
  }
  while (parent && messageMap[parent] && !seen.has(parent)) {
    seen.add(parent);
    path.push(parent);
    parent = messageMap[parent].parent;
  }
  path.reverse();
  if (id) {
    path.push(id);
  }
  while (id) {
    const child: string | undefined = messageMap[id].children[0];
    if (!child || !messageMap[child] || seen.has(child)) {
      break;
    }
    seen.add(child);
    path.push(child);
    id = child;
  }
  const messageArray = path
    .filter((key) => key !== 'system')
    .map((key) => {
      const node = messageMap[key];
      return {
        ...node,
        id: key,
        parent: key === path[0] ? null : node.parent,
        children: key === path[path.length - 1] ? [] : node.children,
        sibling:
          key !== path[0] && node.parent && messageMap[node.parent]
            ? messageMap[node.parent].children
            : [key],
      };
    });
  return messageArray;
};

export const convertUsedChunkToRelatedDocument = (
  usedChunk: UsedChunk
): RelatedDocument => {
  switch (usedChunk.contentType) {
    case 's3': {
      return {
        content: {
          text: usedChunk.content,
        },
        sourceId: usedChunk.rank.toString(),
        sourceName: decodeURIComponent(
          usedChunk.source.split('?')[0].split('/').pop() ?? ''
        ),
        sourceLink: usedChunk.source,
      };
    }
    default: {
      return {
        content: {
          text: usedChunk.content,
        },
        sourceId: usedChunk.rank.toString(),
        sourceLink: usedChunk.source,
      };
    }
  }
};
