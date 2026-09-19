import * as budgets from "aws-cdk-lib/aws-budgets";
import { Construct } from "constructs";

export interface PhilosophyBudgetProps {
  emailAddress: string;
}

// $10/month placeholder, same pattern as arc-personal-assistant - a
// notification, not a hard cutoff. The real number is an open question in
// docs/PLAN.md until there's traffic to size against.
export class PhilosophyBudget extends Construct {
  constructor(scope: Construct, id: string, props: PhilosophyBudgetProps) {
    super(scope, id);

    new budgets.CfnBudget(this, "MonthlyBudget", {
      budget: {
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: 10, unit: "USD" },
      },
      // AWS::Budgets::Budget has its own `resourceTags` property - the
      // stack-level `cdk.Tags.of()` aspect (philosophy-stack.ts) can't
      // reach an L1 CfnBudget, since it isn't ITaggable.
      resourceTags: [{ key: "Project", value: "arc-philosophy" }],
      notificationsWithSubscribers: [
        {
          notification: {
            notificationType: "ACTUAL",
            comparisonOperator: "GREATER_THAN",
            threshold: 80,
            thresholdType: "PERCENTAGE",
          },
          subscribers: [{ subscriptionType: "EMAIL", address: props.emailAddress }],
        },
        {
          notification: {
            notificationType: "FORECASTED",
            comparisonOperator: "GREATER_THAN",
            threshold: 100,
            thresholdType: "PERCENTAGE",
          },
          subscribers: [{ subscriptionType: "EMAIL", address: props.emailAddress }],
        },
      ],
    });
  }
}
