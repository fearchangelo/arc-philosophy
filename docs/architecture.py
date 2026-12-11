"""Renders docs/architecture.png, the AWS architecture diagram in README.md.

Mirrors infra/ (PhilosophyStack in ca-central-1, CertStack in us-east-1).
Update it alongside infra/ changes, then regenerate:

    brew install graphviz            # or your platform's package
    python3 -m venv .venv && .venv/bin/pip install diagrams
    cd docs && ../.venv/bin/python architecture.py
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.aws.compute import Lambda
from diagrams.aws.cost import Budgets
from diagrams.aws.database import Dynamodb
from diagrams.aws.integration import SNS, EventbridgeScheduler
from diagrams.aws.management import Cloudwatch
from diagrams.aws.network import APIGateway, CloudFront, Route53
from diagrams.aws.security import CertificateManager, Cognito, SecretsManager
from diagrams.aws.storage import S3
from diagrams.firebase.grow import FCM
from diagrams.gcp.security import Iam
from diagrams.generic.device import Mobile
from diagrams.generic.os import IOS
from diagrams.gis.geocoding import Nominatim
from diagrams.onprem.client import Users

GRAPH = {
    "pad": "0.5",
    "nodesep": "0.6",
    "ranksep": "1.0",
    "fontsize": "24",
    "splines": "spline",
}
NODE = {"fontsize": "13"}


def disabled() -> Edge:
    return Edge(style="dashed", color="gray", label="disabled")


with Diagram(
    "Practical Philosophy Network on AWS",
    filename="architecture",
    outformat="png",
    direction="TB",
    show=False,
    graph_attr=GRAPH,
    node_attr=NODE,
):
    with Cluster("Clients"):
        browser = Users("Web app\n(React SPA)")
        mobile = Mobile("Android / iOS app\n(Capacitor shell)")

    with Cluster("AWS (ca-central-1)"):
        with Cluster("Edge"):
            dns = Route53("Route 53\napp domain")
            web_cdn = CloudFront("CloudFront\nweb")
            media_cdn = CloudFront("CloudFront\nmedia")
            cert = CertificateManager("ACM certificate\n(us-east-1)")

        with Cluster("Auth"):
            user_pool = Cognito("Cognito user pool\nGoogle, email/password")
            sms = SNS("SNS SMS")

        api = APIGateway("API Gateway\nHTTP API\n(Cognito JWT authorizer)")

        with Cluster("Compute (Lambda)"):
            handler = Lambda("API handler")
            signin_fns = Lambda("Sign-in bootstraps\nApple; phone (off)")
            auth_triggers = Lambda("Custom-auth\ntriggers")
            reminders = Lambda("Meeting reminders\nhourly / daily / Sun")
            collation = Lambda("Weekly photo\ncollation (Mon)")

        scheduler = EventbridgeScheduler("EventBridge\nScheduler")

        with Cluster("Data"):
            table = Dynamodb("DynamoDB\nsingle table")
            web_bucket = S3("S3 web\nSPA + link previews")
            media_bucket = S3("S3 media\nphotos, logos")
            secrets = SecretsManager("Secrets Manager\nOAuth + push creds")

        with Cluster("Operations"):
            alarms = Cloudwatch("CloudWatch alarms\nAPI 5xx, Lambda errors")
            alerts = SNS("SNS alert email")
            budget = Budgets("Monthly budget\nemail alerts")

    with Cluster("External services"):
        google = Iam("Google sign-in")
        apple = IOS("Sign in with Apple")
        fcm = FCM("Firebase Cloud\nMessaging (push)")
        osm = Nominatim("OpenStreetMap\nNominatim (geocoding)")

    # Static site and media
    browser >> dns >> web_cdn >> web_bucket
    cert >> Edge(style="dotted") >> web_cdn
    [browser, mobile] >> media_cdn >> media_bucket

    # Sign-in
    [browser, mobile] >> user_pool
    user_pool >> google
    user_pool >> auth_triggers
    sms << disabled() << auth_triggers
    signin_fns >> user_pool
    signin_fns >> apple

    # API
    [browser, mobile] >> api
    api >> [handler, signin_fns]
    handler >> [table, web_bucket, media_bucket, secrets]
    handler >> [fcm, osm]

    # Scheduled jobs
    scheduler >> [reminders, collation]
    reminders >> [table, web_bucket, fcm]
    collation >> table

    # Operations
    alarms >> alerts
