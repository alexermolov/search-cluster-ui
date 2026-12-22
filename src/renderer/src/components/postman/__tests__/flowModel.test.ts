import { describe, expect, it } from "vitest";
import type { PostmanCollection } from "../../../../../shared/postman";
import {
  makeFolder,
  makeKeyValue,
  makeRequestItem,
} from "../../../../../shared/postman";
import {
  FLOW_FALSE_PORT,
  FLOW_NEXT_PORT,
  FLOW_TRUE_PORT,
  addFlowEdge,
  applyPath,
  createFlow,
  createFlowFromCollection,
  evaluateFlowCondition,
  flowNodePorts,
  flowStartNodeIds,
  makeFlowNode,
  moveFlowNode,
  removeFlowEdge,
  removeFlowNode,
  resolveFlowTemplate,
} from "../flowModel";

function collection(): PostmanCollection {
  const login = makeRequestItem("Login");
  const users = makeRequestItem("Users");
  const health = makeRequestItem("Health");
  return {
    id: "col1",
    name: "API",
    description: "",
    variables: [makeKeyValue("baseUrl", "https://api.test")],
    items: [login, makeFolder("Admin", [users]), health],
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("createFlowFromCollection", () => {
  it("chains every request in tree order", () => {
    const flow = createFlowFromCollection(collection());
    expect(flow.name).toBe("API flow");
    expect(flow.nodes.map((node) => node.name)).toEqual([
      "Login",
      "Users",
      "Health",
    ]);
    expect(flow.nodes.every((node) => node.kind === "request")).toBe(true);
    expect(flow.edges).toHaveLength(2);
    expect(flow.edges[0].from).toBe(flow.nodes[0].id);
    expect(flow.edges[0].to).toBe(flow.nodes[1].id);
    expect(flow.edges[0].fromPort).toBe(FLOW_NEXT_PORT);
    // Chained nodes, so only the first one starts a run.
    expect(flowStartNodeIds(flow)).toEqual([flow.nodes[0].id]);
  });
});

describe("addFlowEdge", () => {
  it("rejects self loops, duplicates and unknown ports", () => {
    const flow = createFlow("Test");
    const a = makeFlowNode("output", 0, 0);
    const b = makeFlowNode("output", 0, 100);
    flow.nodes = [a, b];
    expect(addFlowEdge(flow, a.id, FLOW_NEXT_PORT, a.id)).toBe(flow);
    expect(addFlowEdge(flow, a.id, "bogus", b.id)).toBe(flow);
    expect(addFlowEdge(flow, a.id, FLOW_NEXT_PORT, "missing")).toBe(flow);
    const once = addFlowEdge(flow, a.id, FLOW_NEXT_PORT, b.id);
    expect(once.edges).toHaveLength(1);
    expect(addFlowEdge(once, a.id, FLOW_NEXT_PORT, b.id)).toBe(once);
  });

  it("lets next fan out but keeps each condition port to a single target", () => {
    const flow = createFlow("Test");
    const start = makeFlowNode("request", 0, 0);
    const cond = makeFlowNode("condition", 0, 100);
    const out1 = makeFlowNode("output", 0, 200);
    const out2 = makeFlowNode("output", 0, 300);
    flow.nodes = [start, cond, out1, out2];

    let next = addFlowEdge(flow, start.id, FLOW_NEXT_PORT, cond.id);
    next = addFlowEdge(next, start.id, FLOW_NEXT_PORT, out1.id);
    expect(next.edges.filter((edge) => edge.from === start.id)).toHaveLength(2);

    next = addFlowEdge(next, cond.id, FLOW_TRUE_PORT, out1.id);
    next = addFlowEdge(next, cond.id, FLOW_TRUE_PORT, out2.id);
    const trueEdges = next.edges.filter(
      (edge) => edge.from === cond.id && edge.fromPort === FLOW_TRUE_PORT,
    );
    expect(trueEdges).toHaveLength(1);
    expect(trueEdges[0].to).toBe(out2.id);

    next = addFlowEdge(next, cond.id, FLOW_FALSE_PORT, out1.id);
    expect(
      flowNodePorts(cond.kind).every((port) =>
        next.edges.some(
          (edge) => edge.from === cond.id && edge.fromPort === port,
        ),
      ),
    ).toBe(true);
  });
});

describe("removeFlowEdge / removeFlowNode", () => {
  it("drops edges connected to a removed node", () => {
    const flow = createFlow("Test");
    const a = makeFlowNode("output", 0, 0);
    const b = makeFlowNode("output", 0, 100);
    const c = makeFlowNode("output", 0, 200);
    flow.nodes = [a, b, c];
    let next = addFlowEdge(flow, a.id, FLOW_NEXT_PORT, b.id);
    next = addFlowEdge(next, b.id, FLOW_NEXT_PORT, c.id);
    const afterNode = removeFlowNode(next, b.id);
    expect(afterNode.nodes.map((node) => node.id)).toEqual([a.id, c.id]);
    expect(afterNode.edges).toHaveLength(0);
    const edgeId = afterNode.edges.length;
    expect(edgeId).toBe(0);
    const withEdge = addFlowEdge(afterNode, a.id, FLOW_NEXT_PORT, c.id);
    const edge = withEdge.edges[0];
    expect(removeFlowEdge(withEdge, edge.id).edges).toHaveLength(0);
  });
});

describe("moveFlowNode", () => {
  it("clamps coordinates at zero and rounds them", () => {
    const flow = createFlow("Test");
    const node = makeFlowNode("output", 10, 10);
    flow.nodes = [node];
    const moved = moveFlowNode(flow, node.id, -40.6, 12.4);
    expect(moved.nodes[0].x).toBe(0);
    expect(moved.nodes[0].y).toBe(12);
  });
});

describe("applyPath", () => {
  const value = { body: { items: [{ id: "first" }], token: "abc" }, status: 200 };

  it("reads dot and bracket paths", () => {
    expect(applyPath(value, "body.items.0.id")).toBe("first");
    expect(applyPath(value, "body.items[0].id")).toBe("first");
    expect(applyPath(value, "status")).toBe(200);
  });

  it("returns the value for an empty path and undefined for misses", () => {
    expect(applyPath(value, "")).toBe(value);
    expect(applyPath(value, "  ")).toBe(value);
    expect(applyPath(value, "body.missing.deep")).toBeUndefined();
    expect(applyPath(null, "body")).toBeUndefined();
  });
});

describe("evaluateFlowCondition", () => {
  it("handles equals across value types", () => {
    expect(evaluateFlowCondition("equals", 200, "200")).toBe(true);
    expect(evaluateFlowCondition("equals", 200, "201")).toBe(false);
    expect(evaluateFlowCondition("equals", true, "true")).toBe(true);
    expect(evaluateFlowCondition("equals", null, "null")).toBe(true);
    expect(evaluateFlowCondition("equals", "ok", "ok")).toBe(true);
    expect(evaluateFlowCondition("notEquals", "ok", "fail")).toBe(true);
  });

  it("handles contains for strings, arrays and objects", () => {
    expect(evaluateFlowCondition("contains", "hello world", "world")).toBe(true);
    expect(evaluateFlowCondition("contains", "hello", "bye")).toBe(false);
    expect(
      evaluateFlowCondition("contains", ["a", "b"], "b"),
    ).toBe(true);
    expect(evaluateFlowCondition("contains", { role: "admin" }, "admin")).toBe(
      true,
    );
    expect(evaluateFlowCondition("contains", undefined, "x")).toBe(false);
  });

  it("handles exists and truthy", () => {
    expect(evaluateFlowCondition("exists", 0, "")).toBe(true);
    expect(evaluateFlowCondition("exists", undefined, "")).toBe(false);
    expect(evaluateFlowCondition("exists", null, "")).toBe(false);
    expect(evaluateFlowCondition("truthy", "x", "")).toBe(true);
    expect(evaluateFlowCondition("truthy", "", "")).toBe(false);
  });
});

describe("resolveFlowTemplate", () => {
  it("substitutes known variables and leaves unknown ones intact", () => {
    expect(
      resolveFlowTemplate("Bearer {{token}} / {{missing}}", { token: "abc" }),
    ).toBe("Bearer abc / {{missing}}");
    expect(resolveFlowTemplate("no vars", {})).toBe("no vars");
  });
});
