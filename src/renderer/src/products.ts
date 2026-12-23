export type ProductId = "search" | "kafka" | "redis" | "postman" | "mockserver";

export interface ProductDef {
  id: ProductId;
  /** Short name used in the top navigation bar. */
  label: string;
  /** Full name shown on the product picker card. */
  title: string;
  icon: string;
  iconClass: string;
  cardDescription: string;
  action: string;
}

export const PRODUCTS: ProductDef[] = [
  {
    id: "search",
    label: "Elasticsearch",
    title: "Elasticsearch",
    icon: "◉",
    iconClass: "elastic-icon",
    cardDescription:
      "Manage Elasticsearch and OpenSearch clusters, indices, and queries.",
    action: "Open cluster browser",
  },
  {
    id: "kafka",
    label: "Kafka",
    title: "Apache Kafka",
    icon: "▤",
    iconClass: "kafka-icon",
    cardDescription:
      "Browse topics, inspect messages, and find consumer subscriptions.",
    action: "Open Kafka browser",
  },
  {
    id: "redis",
    label: "Redis",
    title: "Redis",
    icon: "◉",
    iconClass: "redis-icon",
    cardDescription:
      "Browse and edit keys, inspect server info, and run Redis commands.",
    action: "Open Redis browser",
  },
  {
    id: "postman",
    label: "Postman",
    title: "Postman",
    icon: "✈",
    iconClass: "postman-icon",
    cardDescription:
      "Build, send, and organise HTTP requests in reusable collections.",
    action: "Open API client",
  },
  {
    id: "mockserver",
    label: "Mock Server",
    title: "Mock Server",
    icon: "⚡",
    iconClass: "mock-server-icon",
    cardDescription:
      "Serve saved response examples from Postman collections over local HTTP.",
    action: "Open mock server",
  },
];
